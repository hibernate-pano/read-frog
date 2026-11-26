import type { Browser } from "#imports"
import type {
  BackgroundStreamPortName,
  BackgroundStreamSnapshot,
  BackgroundStreamStructuredObjectSerializablePayload,
  BackgroundStreamTextSerializablePayload,
  BackgroundStructuredObjectStreamSnapshot,
  BackgroundTextStreamSnapshot,
  StartMessageParseResult,
  StreamPortHandler,
  StreamPortRequestMessage,
  StreamPortResponse,
  StreamPortResponseWithoutStreamRequestId,
  StreamRuntimeOptions,
  ThinkingSnapshot,
} from "@/types/background-stream"
import type { ErrorAction } from "@/utils/error-action"
import { generateText, Output, parsePartialJson, streamText } from "ai"
import { z } from "zod"
import { BACKGROUND_STREAM_PORTS } from "@/types/background-stream"
import { createStructuredObjectSchema } from "@/utils/ai/structured-object-schema"
import { extractAISDKErrorMessage } from "@/utils/error/extract-message"
import { createLogger } from "@/utils/logging/logger"
import { buildLocalGenerateTextParams } from "@/utils/providers/generate-params"
import { getLanguageModelForConfig } from "@/utils/providers/model"

const log = createLogger("background/background-stream")

const invalidStreamStartPayloadMessage = "Invalid stream start payload"
const aiStreamProtocolErrorMessage = "Invalid AI stream response."
const aiOutputValidationErrorMessage = "AI output does not match the expected format."
const aiOutputLengthLimitErrorMessage =
  "The AI output reached the length limit. Please reduce the requested output length and try again."

type AiStreamPart = Record<string, unknown> & { type: string }

function createStreamAbortError(message: string) {
  return new DOMException(message, "AbortError")
}

function isAbortLikeError(error: unknown) {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  )
}

const streamPortStartEnvelopeSchema = z.object({
  type: z.literal("start"),
  streamRequestId: z.string().trim().min(1),
  payload: z.unknown(),
})

/**
 * The wire is a trust boundary: a content script from a previous version can
 * still send a payload this build no longer produces, so the shape is checked
 * on arrival rather than assumed.
 */
const baseStreamPayloadSchema = z
  .object({
    providerId: z.string().trim().min(1),
    providerConfig: z.unknown().optional(),
  })
  .loose()

const structuredObjectFieldSchema = z.object({
  name: z.string().trim().min(1),
  type: z.enum(["string", "number", "boolean", "string[]"]),
})

const structuredObjectPayloadSchema = baseStreamPayloadSchema
  .extend({
    outputSchema: z.array(structuredObjectFieldSchema).min(1),
  })
  .superRefine((payload, ctx) => {
    const nameSet = new Set<string>()
    payload.outputSchema.forEach((field, index) => {
      if (nameSet.has(field.name)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate output schema name "${field.name}".`,
          path: ["outputSchema", index, "name"],
        })
        return
      }
      nameSet.add(field.name)
    })
  })

function createStartMessageParser<TSerializablePayload>(payloadSchema: z.ZodTypeAny) {
  return (msg: unknown): StartMessageParseResult<TSerializablePayload> => {
    const envelopeResult = streamPortStartEnvelopeSchema.safeParse(msg)
    if (!envelopeResult.success) {
      return { success: false }
    }

    const payloadResult = payloadSchema.safeParse(envelopeResult.data.payload)
    if (!payloadResult.success) {
      return {
        success: false,
        streamRequestId: envelopeResult.data.streamRequestId,
      }
    }

    return {
      success: true,
      message: {
        type: "start",
        streamRequestId: envelopeResult.data.streamRequestId,
        payload: payloadResult.data as TSerializablePayload,
      },
    }
  }
}

function createStreamPortHandler<TSerializablePayload, TResponse>(
  streamFn: (
    serializablePayload: TSerializablePayload,
    options: StreamRuntimeOptions<TResponse>,
  ) => Promise<TResponse>,
  startMessageParser: (msg: unknown) => StartMessageParseResult<TSerializablePayload>,
) {
  return (port: Browser.runtime.Port) => {
    const abortController = new AbortController()
    let isActive = true
    let hasStarted = false
    let streamRequestId: string | undefined
    let messageListener: ((rawMessage: unknown) => void) | undefined
    let disconnectListener: (() => void) | undefined

    const safePost = (response: StreamPortResponseWithoutStreamRequestId<TResponse>) => {
      if (!isActive || abortController.signal.aborted || !streamRequestId) {
        return
      }
      try {
        const message: StreamPortResponse<TResponse> = {
          ...response,
          streamRequestId,
        }
        port.postMessage(message)
      } catch (error) {
        log.error("Stream port post failed", { error })
      }
    }

    const cleanup = () => {
      if (!isActive) {
        return
      }
      isActive = false
      if (messageListener) {
        port.onMessage.removeListener(messageListener)
      }
      if (disconnectListener) {
        port.onDisconnect.removeListener(disconnectListener)
      }
    }

    disconnectListener = () => {
      abortController.abort(createStreamAbortError("stream port disconnected"))
      cleanup()
    }

    messageListener = async (rawMessage: unknown) => {
      const requestMessage = rawMessage as
        | StreamPortRequestMessage<TSerializablePayload>
        | undefined
      if (requestMessage?.type === "ping") {
        return
      }

      if (hasStarted) {
        return
      }

      const parseResult = startMessageParser(rawMessage)
      if (!parseResult.success) {
        if (parseResult.streamRequestId) {
          streamRequestId = parseResult.streamRequestId
          safePost({
            type: "error",
            error: { message: invalidStreamStartPayloadMessage },
          })
        }

        cleanup()
        try {
          port.disconnect()
        } catch {
          // The port may already be closed due to a race with onDisconnect.
        }
        return
      }

      const startMessage = parseResult.message
      streamRequestId = startMessage.streamRequestId
      hasStarted = true
      let streamError: unknown

      try {
        const result = await streamFn(startMessage.payload, {
          signal: abortController.signal,
          onChunk: (snapshot) => {
            safePost({ type: "chunk", data: snapshot })
          },
          onError: (error) => {
            if (streamError === undefined) {
              streamError = error
            }
          },
        })

        if (streamError !== undefined) {
          throw streamError instanceof Error
            ? new Error(streamError.message, { cause: streamError })
            : new Error(typeof streamError === "string" ? streamError : "Unknown stream error")
        }

        if (!abortController.signal.aborted) {
          safePost({ type: "done", data: result })
        }
      } catch (error) {
        const finalError = streamError ?? error
        if (abortController.signal.aborted || isAbortLikeError(finalError)) {
          return
        }

        log.error("Stream Function failed", { error: finalError })
        safePost({
          type: "error",
          error: {
            message: extractAISDKErrorMessage(finalError),
            action: finalError instanceof BackgroundStreamError ? finalError.action : undefined,
          },
        })
      } finally {
        cleanup()
        try {
          port.disconnect()
        } catch {
          // The port may already be closed due to a race with onDisconnect.
        }
      }
    }

    port.onMessage.addListener(messageListener)
    port.onDisconnect.addListener(disconnectListener)
  }
}

function createStreamSnapshot<TOutput>(
  output: TOutput,
  thinking: ThinkingSnapshot,
): BackgroundStreamSnapshot<TOutput> {
  return {
    output: output !== null && typeof output === "object" ? { ...output } : output,
    thinking: { ...thinking },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

class BackgroundStreamError extends Error {
  readonly action?: ErrorAction

  constructor(
    readonly code: string,
    message: string,
    options?: { cause?: unknown; retryAfterMs?: number; action?: ErrorAction },
  ) {
    super(message, { cause: options?.cause })
    this.name = "BackgroundStreamError"
    this.action = options?.action
  }
}

function toAiStreamPart(part: unknown): AiStreamPart {
  return isRecord(part) && typeof part.type === "string"
    ? (part as AiStreamPart)
    : { type: "unknown" }
}

function getStringPartField(part: Record<string, unknown>, field: string): string {
  const value = part[field]
  return typeof value === "string" ? value : ""
}

function getStreamPartError(part: Record<string, unknown>): unknown {
  const error = part.error
  if (error instanceof Error) return error
  return new Error(typeof error === "string" ? error : "Unknown stream error")
}

function getStreamFinishReason(part: Record<string, unknown>): string | undefined {
  return typeof part.finishReason === "string" ? part.finishReason : undefined
}

/**
 * Reasoning is over once the answer starts coming out, so the first output delta
 * closes the thinking phase. Models that emit no reasoning at all never send
 * `reasoning-end`, and without this they would stay "thinking" for the whole
 * stream while their output is already rendering. Models that interleave need no
 * special case: a later `reasoning-delta` reopens the phase on its own.
 */
function endThinkingOnOutput(thinking: ThinkingSnapshot): ThinkingSnapshot {
  return thinking.status === "thinking" ? { ...thinking, status: "complete" } : thinking
}

function validateFinishedStream(hasFinish: boolean, finishReason: string | undefined): void {
  if (!hasFinish) {
    throw new BackgroundStreamError("stream_protocol_error", aiStreamProtocolErrorMessage)
  }

  if (finishReason === "length") {
    throw new BackgroundStreamError("output_validation_failed", aiOutputLengthLimitErrorMessage)
  }
}

async function consumeTextPartStream(
  partStream: AsyncIterable<unknown>,
  options: {
    onChunk?: StreamRuntimeOptions<BackgroundTextStreamSnapshot>["onChunk"]
    signal?: AbortSignal
  },
): Promise<BackgroundTextStreamSnapshot> {
  const { onChunk, signal } = options
  let cumulativeText = ""
  let thinking: ThinkingSnapshot = {
    status: "thinking",
    text: "",
  }
  let hasFinish = false
  let finishReason: string | undefined

  for await (const rawPart of partStream) {
    if (signal?.aborted) {
      throw new DOMException("stream aborted", "AbortError")
    }

    const part = toAiStreamPart(rawPart)
    switch (part.type) {
      case "text-delta": {
        cumulativeText += getStringPartField(part, "text")
        thinking = endThinkingOnOutput(thinking)
        onChunk?.(createStreamSnapshot(cumulativeText, thinking))
        break
      }
      case "reasoning-start": {
        thinking = {
          ...thinking,
          status: "thinking",
        }
        break
      }
      case "reasoning-delta": {
        thinking = {
          status: "thinking",
          text: thinking.text + getStringPartField(part, "text"),
        }
        onChunk?.(createStreamSnapshot(cumulativeText, thinking))
        break
      }
      case "reasoning-end": {
        thinking = {
          ...thinking,
          status: "complete",
        }
        onChunk?.(createStreamSnapshot(cumulativeText, thinking))
        break
      }
      case "reasoning-file": {
        break
      }
      case "finish": {
        hasFinish = true
        finishReason = getStreamFinishReason(part)
        break
      }
      case "error": {
        throw getStreamPartError(part)
      }
      default: {
        break
      }
    }
  }

  validateFinishedStream(hasFinish, finishReason)

  thinking = {
    ...thinking,
    status: "complete",
  }

  return createStreamSnapshot(cumulativeText, thinking)
}

async function consumeStructuredObjectPartStream<TOutput extends Record<string, unknown>>(
  partStream: AsyncIterable<unknown>,
  options: {
    objectSchema: z.ZodType<TOutput>
    onChunk?: StreamRuntimeOptions<BackgroundStructuredObjectStreamSnapshot>["onChunk"]
    signal?: AbortSignal
  },
): Promise<BackgroundStreamSnapshot<TOutput>> {
  const { objectSchema, onChunk, signal } = options
  let cumulativeText = ""
  let cumulativeValue: Record<string, unknown> = {}
  let thinking: ThinkingSnapshot = {
    status: "thinking",
    text: "",
  }
  let hasFinish = false
  let finishReason: string | undefined

  for await (const rawPart of partStream) {
    if (signal?.aborted) {
      throw new DOMException("stream aborted", "AbortError")
    }

    const part = toAiStreamPart(rawPart)
    switch (part.type) {
      case "text-delta": {
        cumulativeText += getStringPartField(part, "text")
        thinking = endThinkingOnOutput(thinking)
        const partial = await parsePartialJson(cumulativeText)
        if (isRecord(partial.value)) {
          cumulativeValue = { ...cumulativeValue, ...partial.value }
          onChunk?.(createStreamSnapshot(cumulativeValue, thinking))
        }
        break
      }
      case "reasoning-start": {
        thinking = {
          ...thinking,
          status: "thinking",
        }
        break
      }
      case "reasoning-delta": {
        thinking = {
          status: "thinking",
          text: thinking.text + getStringPartField(part, "text"),
        }
        onChunk?.(createStreamSnapshot(cumulativeValue, thinking))
        break
      }
      case "reasoning-end": {
        thinking = {
          ...thinking,
          status: "complete",
        }
        onChunk?.(createStreamSnapshot(cumulativeValue, thinking))
        break
      }
      case "reasoning-file": {
        break
      }
      case "finish": {
        hasFinish = true
        finishReason = getStreamFinishReason(part)
        break
      }
      case "error": {
        throw getStreamPartError(part)
      }
      default: {
        break
      }
    }
  }

  validateFinishedStream(hasFinish, finishReason)

  try {
    const finalJson = await parsePartialJson(cumulativeText)
    const finalValue = objectSchema.parse(finalJson.value)
    thinking = {
      ...thinking,
      status: "complete",
    }

    return createStreamSnapshot(finalValue, thinking)
  } catch (error) {
    throw new BackgroundStreamError("output_validation_failed", aiOutputValidationErrorMessage, {
      cause: error,
    })
  }
}

/**
 * One text generation against the user's provider, collected into a string.
 *
 * Four callers are non-streaming `generateText` calls — the page summary, the
 * video summary, subtitle segmentation, and language detection. They share the
 * one call so a provider change lands in one place.
 */
export async function generateTextForProviderRef(
  payload: {
    providerRef: { kind: "local"; config: import("@/types/config/provider").LLMProviderConfig }
    instructions: string
    prompt: string
    maxRetries?: number
  },
  options: { signal?: AbortSignal } = {},
): Promise<string> {
  const { providerRef, instructions, prompt, maxRetries } = payload
  const { signal } = options

  if (signal?.aborted) {
    throw new DOMException("stream aborted", "AbortError")
  }

  // Built from the config the ref carries, not looked up by id: every other
  // parameter below already comes from the ref, so re-reading storage would
  // pair a model from the current row with reasoning/temperature/providerOptions
  // computed from the snapshot the caller captured.
  const model = getLanguageModelForConfig(providerRef.config)
  const { text } = await generateText({
    model,
    instructions,
    prompt,
    // maxRetries: 0 — retries belong to the RequestQueue, which meters them
    // against the token bucket; ai-sdk's hidden default (2) would issue extra
    // HTTP attempts invisible to the rate limiter.
    maxRetries: maxRetries ?? 0,
    abortSignal: signal,
    ...buildLocalGenerateTextParams(providerRef.config),
  })
  return text.trim()
}

async function createLocalTextPartStream(
  serializablePayload: BackgroundStreamTextSerializablePayload,
  options: StreamRuntimeOptions<BackgroundTextStreamSnapshot> = {},
): Promise<AsyncIterable<unknown>> {
  const { providerConfig, ...streamTextParams } = serializablePayload
  const { signal, onError } = options

  if (!providerConfig) {
    throw new BackgroundStreamError("invalid_request", "A text stream requires a provider config")
  }

  const model = getLanguageModelForConfig(providerConfig)
  const result = streamText({
    ...(streamTextParams as unknown as Parameters<typeof streamText>[0]),
    ...buildLocalGenerateTextParams(providerConfig),
    model,
    abortSignal: signal,
    onError: ({ error }) => {
      onError?.(error)
    },
  })

  return result.stream
}

export async function runStreamTextInBackground(
  serializablePayload: BackgroundStreamTextSerializablePayload,
  options: StreamRuntimeOptions<BackgroundTextStreamSnapshot> = {},
): Promise<BackgroundTextStreamSnapshot> {
  const { signal, onChunk } = options

  if (signal?.aborted) {
    throw new DOMException("stream aborted", "AbortError")
  }

  const partStream = await createLocalTextPartStream(serializablePayload, options)
  return consumeTextPartStream(partStream, {
    onChunk,
    signal,
  })
}

async function createLocalStructuredObjectPartStream<TOutput extends Record<string, unknown>>(
  serializablePayload: BackgroundStreamStructuredObjectSerializablePayload,
  objectSchema: z.ZodType<TOutput>,
  options: StreamRuntimeOptions<BackgroundStructuredObjectStreamSnapshot> = {},
): Promise<AsyncIterable<unknown>> {
  const { providerConfig, outputSchema: _outputSchema, ...streamParams } = serializablePayload
  const { signal, onError } = options

  if (!providerConfig) {
    throw new BackgroundStreamError(
      "invalid_request",
      "A structured object stream requires a provider config",
    )
  }

  const model = getLanguageModelForConfig(providerConfig)
  const result = streamText({
    ...(streamParams as unknown as Parameters<typeof streamText>[0]),
    ...buildLocalGenerateTextParams(providerConfig),
    model,
    output: Output.object({
      schema: objectSchema,
    }),
    abortSignal: signal,
    onError: ({ error }) => {
      onError?.(error)
    },
  })

  return result.stream
}

export async function runStructuredObjectStreamInBackground(
  serializablePayload: BackgroundStreamStructuredObjectSerializablePayload,
  options: StreamRuntimeOptions<BackgroundStructuredObjectStreamSnapshot> = {},
): Promise<BackgroundStructuredObjectStreamSnapshot> {
  const { signal, onChunk } = options

  if (signal?.aborted) {
    throw new DOMException("stream aborted", "AbortError")
  }

  const objectSchema = createStructuredObjectSchema(serializablePayload.outputSchema)
  const partStream = await createLocalStructuredObjectPartStream(
    serializablePayload,
    objectSchema,
    options,
  )
  return consumeStructuredObjectPartStream(partStream, {
    objectSchema,
    onChunk,
    signal,
  })
}

const parseStreamTextStartMessage =
  createStartMessageParser<BackgroundStreamTextSerializablePayload>(baseStreamPayloadSchema)
const parseStructuredObjectStartMessage =
  createStartMessageParser<BackgroundStreamStructuredObjectSerializablePayload>(
    structuredObjectPayloadSchema,
  )

export const handleStreamTextPort = createStreamPortHandler<
  BackgroundStreamTextSerializablePayload,
  BackgroundTextStreamSnapshot
>(runStreamTextInBackground, parseStreamTextStartMessage)

export const handleStreamStructuredObjectPort = createStreamPortHandler<
  BackgroundStreamStructuredObjectSerializablePayload,
  BackgroundStructuredObjectStreamSnapshot
>(runStructuredObjectStreamInBackground, parseStructuredObjectStartMessage)

export const BACKGROUND_STREAM_PORT_HANDLERS: Readonly<
  Record<BackgroundStreamPortName, StreamPortHandler>
> = {
  [BACKGROUND_STREAM_PORTS.streamText]: handleStreamTextPort,
  [BACKGROUND_STREAM_PORTS.streamStructuredObject]: handleStreamStructuredObjectPort,
}

export function dispatchBackgroundStreamPort(port: Browser.runtime.Port): boolean {
  const handler = BACKGROUND_STREAM_PORT_HANDLERS[port.name as BackgroundStreamPortName]
  if (!handler) {
    return false
  }

  handler(port)
  return true
}
