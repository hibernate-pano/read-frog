import type { BackgroundStructuredObjectStreamSnapshot } from "@/types/background-stream"
import type { LLMProviderConfig } from "@/types/config/provider"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { DEFAULT_PROVIDER_CONFIG } from "@/utils/constants/providers"
import { ProviderSetupError } from "@/utils/providers/provider-setup-error"

const streamTextMock = vi.fn<(...args: any[]) => any>()
const generateTextMock = vi.fn<(...args: any[]) => any>()
const outputObjectMock = vi.fn<(...args: any[]) => any>((params: Record<string, unknown>) => params)
const getLanguageModelForConfigMock = vi.fn<(...args: any[]) => any>()
const parsePartialJsonMock = vi.fn<(...args: any[]) => any>(async (text: string | undefined) => {
  if (!text) {
    return { state: "undefined-input", value: undefined }
  }

  try {
    return { state: "successful-parse", value: JSON.parse(text) }
  } catch {
    try {
      return { state: "repaired-parse", value: JSON.parse(`${text}}`) }
    } catch {
      return { state: "failed-parse", value: undefined }
    }
  }
})

class MockNoOutputGeneratedError extends Error {
  static isInstance(error: unknown): error is MockNoOutputGeneratedError {
    return error instanceof MockNoOutputGeneratedError
  }
}

vi.mock("ai", () => ({
  streamText: streamTextMock,
  generateText: generateTextMock,
  parsePartialJson: parsePartialJsonMock,
  NoOutputGeneratedError: MockNoOutputGeneratedError,
  Output: {
    object: outputObjectMock,
  },
}))

vi.mock("@/utils/providers/model", () => ({
  getLanguageModelForConfig: getLanguageModelForConfigMock,
}))

/** The provider snapshot every request in this build carries with it. */
const PROVIDER_CONFIG: LLMProviderConfig = {
  ...DEFAULT_PROVIDER_CONFIG["openai-compatible"],
  temperature: 0.3,
}

function createMockPort(name: string) {
  let messageListener: ((message: unknown) => void | Promise<void>) | undefined
  let disconnectListener: (() => void) | undefined

  const postMessage = vi.fn<(...args: any[]) => any>()
  const disconnect = vi.fn<(...args: any[]) => any>()

  const port = {
    name,
    postMessage,
    disconnect,
    onMessage: {
      addListener: vi.fn<(...args: any[]) => any>(
        (listener: (message: unknown) => void | Promise<void>) => {
          messageListener = listener
        },
      ),
      removeListener: vi.fn<(...args: any[]) => any>(
        (listener: (message: unknown) => void | Promise<void>) => {
          if (messageListener === listener) {
            messageListener = undefined
          }
        },
      ),
    },
    onDisconnect: {
      addListener: vi.fn<(...args: any[]) => any>((listener: () => void) => {
        disconnectListener = listener
      }),
      removeListener: vi.fn<(...args: any[]) => any>((listener: () => void) => {
        if (disconnectListener === listener) {
          disconnectListener = undefined
        }
      }),
    },
  }

  return {
    port,
    postMessage,
    disconnect,
    async emitMessage(message: unknown) {
      if (!messageListener) {
        throw new Error("Port message listener is not registered")
      }
      await messageListener(message)
    },
    emitDisconnect() {
      disconnectListener?.()
    },
  }
}

describe("background-stream", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    fakeBrowser.reset()
  })

  it("streams structured object output from background", async () => {
    getLanguageModelForConfigMock.mockReturnValue("mock-model")
    streamTextMock.mockReturnValue({
      stream: (async function* () {
        yield { type: "text-delta", text: '{"score":97' }
        yield { type: "text-delta", text: ',"summary":"Strong argument structure"}' }
        yield { type: "finish", finishReason: "stop" }
      })(),
      get output() {
        throw new Error("structured stream should not consume output separately")
      },
      get partialOutputStream() {
        throw new Error("structured stream should not consume partialOutputStream separately")
      },
    })

    const chunkSnapshots: BackgroundStructuredObjectStreamSnapshot[] = []
    const { runStructuredObjectStreamInBackground } = await import("../background-stream")
    const result = await runStructuredObjectStreamInBackground(
      {
        providerId: PROVIDER_CONFIG.id,
        providerConfig: PROVIDER_CONFIG,
        prompt: "Analyze selection",
        outputSchema: [
          { name: "score", type: "number" },
          { name: "summary", type: "string" },
        ],
      },
      {
        onChunk: (snapshot) => {
          chunkSnapshots.push(snapshot)
        },
      },
    )

    expect(getLanguageModelForConfigMock).toHaveBeenCalledWith(PROVIDER_CONFIG)
    expect(streamTextMock).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "mock-model",
        prompt: "Analyze selection",
      }),
    )
    expect(result).toEqual({
      output: {
        score: 97,
        summary: "Strong argument structure",
      },
      thinking: {
        status: "complete",
        text: "",
      },
    })
    expect(chunkSnapshots).toEqual([
      {
        output: { score: 97 },
        thinking: {
          status: "complete",
          text: "",
        },
      },
      {
        output: { score: 97, summary: "Strong argument structure" },
        thinking: {
          status: "complete",
          text: "",
        },
      },
    ])

    const schemaArg = outputObjectMock.mock.calls[0]![0].schema as {
      safeParse: (value: unknown) => { success: boolean }
    }
    expect(
      schemaArg.safeParse({
        score: 99,
        summary: "text",
      }).success,
    ).toBe(true)
    expect(
      schemaArg.safeParse({
        score: null,
        summary: null,
      }).success,
    ).toBe(true)
    expect(
      schemaArg.safeParse({
        score: "99",
        summary: "text",
      }).success,
    ).toBe(false)
  })

  it("treats structured object streams without finish as protocol errors", async () => {
    getLanguageModelForConfigMock.mockReturnValue("mock-model")
    streamTextMock.mockReturnValue({
      stream: (async function* () {
        yield { type: "text-delta", text: '{"score":97}' }
      })(),
    })

    const { runStructuredObjectStreamInBackground } = await import("../background-stream")

    await expect(
      runStructuredObjectStreamInBackground({
        providerId: PROVIDER_CONFIG.id,
        providerConfig: PROVIDER_CONFIG,
        prompt: "Analyze selection",
        outputSchema: [{ name: "score", type: "number" }],
      }),
    ).rejects.toThrow("Invalid AI stream response.")
  })

  it("treats length-finished structured object streams as truncated output", async () => {
    getLanguageModelForConfigMock.mockReturnValue("mock-model")
    streamTextMock.mockReturnValue({
      stream: (async function* () {
        yield { type: "text-delta", text: '{"summary":"partial but parseable' }
        yield { type: "finish", finishReason: "length" }
      })(),
    })

    const { runStructuredObjectStreamInBackground } = await import("../background-stream")

    await expect(
      runStructuredObjectStreamInBackground({
        providerId: PROVIDER_CONFIG.id,
        providerConfig: PROVIDER_CONFIG,
        prompt: "Analyze selection",
        outputSchema: [{ name: "summary", type: "string" }],
      }),
    ).rejects.toThrow(
      "The AI output reached the length limit. Please reduce the requested output length and try again.",
    )
  })

  it("treats text streams without finish as protocol errors", async () => {
    getLanguageModelForConfigMock.mockReturnValue("mock-model")
    streamTextMock.mockReturnValue({
      stream: (async function* () {
        yield { type: "text-delta", text: "Hello" }
      })(),
    })

    const { runStreamTextInBackground } = await import("../background-stream")

    await expect(
      runStreamTextInBackground({
        providerId: PROVIDER_CONFIG.id,
        providerConfig: PROVIDER_CONFIG,
        prompt: "Say hello",
      }),
    ).rejects.toThrow("Invalid AI stream response.")
  })

  it("treats length-finished text streams as truncated output", async () => {
    getLanguageModelForConfigMock.mockReturnValue("mock-model")
    streamTextMock.mockReturnValue({
      stream: (async function* () {
        yield { type: "text-delta", text: "partial" }
        yield { type: "finish", finishReason: "length" }
      })(),
    })

    const { runStreamTextInBackground } = await import("../background-stream")

    await expect(
      runStreamTextInBackground({
        providerId: PROVIDER_CONFIG.id,
        providerConfig: PROVIDER_CONFIG,
        prompt: "Say hello",
      }),
    ).rejects.toThrow(
      "The AI output reached the length limit. Please reduce the requested output length and try again.",
    )
  })

  it("streams text via background stream port handler", async () => {
    getLanguageModelForConfigMock.mockReturnValue("mock-model")
    streamTextMock.mockReturnValue({
      stream: (async function* () {
        yield { type: "text-delta", text: "Hello" }
        yield { type: "text-delta", text: " world" }
        yield { type: "finish", finishReason: "stop" }
      })(),
      output: Promise.resolve("Hello world"),
    })

    const { handleStreamTextPort } = await import("../background-stream")
    const mockPort = createMockPort("stream-text")

    handleStreamTextPort(mockPort.port as never)
    await mockPort.emitMessage({
      type: "start",
      streamRequestId: "req-text-1",
      payload: {
        providerId: PROVIDER_CONFIG.id,
        providerConfig: PROVIDER_CONFIG,
        instructions: "Be concise",
        prompt: "Say hello",
      },
    })

    expect(streamTextMock).toHaveBeenCalledWith(
      expect.objectContaining({
        instructions: "Be concise",
        prompt: "Say hello",
      }),
    )
    expect(mockPort.postMessage).toHaveBeenNthCalledWith(1, {
      type: "chunk",
      streamRequestId: "req-text-1",
      data: {
        output: "Hello",
        thinking: {
          status: "complete",
          text: "",
        },
      },
    })
    expect(mockPort.postMessage).toHaveBeenNthCalledWith(2, {
      type: "chunk",
      streamRequestId: "req-text-1",
      data: {
        output: "Hello world",
        thinking: {
          status: "complete",
          text: "",
        },
      },
    })
    expect(mockPort.postMessage).toHaveBeenNthCalledWith(3, {
      type: "done",
      streamRequestId: "req-text-1",
      data: {
        output: "Hello world",
        thinking: {
          status: "complete",
          text: "",
        },
      },
    })
    expect(mockPort.disconnect).toHaveBeenCalledTimes(1)
  })

  it("builds the model and its generation settings from the snapshot the caller sent", async () => {
    getLanguageModelForConfigMock.mockReturnValue("snapshot-model")
    streamTextMock.mockReturnValue({
      stream: (async function* () {
        yield { type: "text-delta", text: "Snapshot summary" }
        yield { type: "finish", finishReason: "stop" }
      })(),
    })
    const { handleStreamTextPort } = await import("../background-stream")
    const mockPort = createMockPort("stream-text")
    handleStreamTextPort(mockPort.port as never)
    await mockPort.emitMessage({
      type: "start",
      streamRequestId: "summary-snapshot",
      payload: {
        providerId: PROVIDER_CONFIG.id,
        providerConfig: PROVIDER_CONFIG,
        instructions: "Summarize",
        prompt: "Video contents",
        // The snapshot's own temperature is what the model runs on, not this one.
        temperature: 0.9,
      },
    })

    expect(getLanguageModelForConfigMock).toHaveBeenCalledWith(PROVIDER_CONFIG)
    expect(streamTextMock).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "snapshot-model",
        temperature: 0.3,
      }),
    )
    expect(streamTextMock.mock.calls[0]![0]).not.toHaveProperty("providerConfig")
    expect(mockPort.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "done",
        data: expect.objectContaining({ output: "Snapshot summary" }),
      }),
    )
  })

  it.each([
    { portName: "stream-text", payload: { providerId: "no-snapshot" } },
    {
      portName: "stream-structured-object",
      payload: { providerId: "no-snapshot", outputSchema: [{ name: "score", type: "number" }] },
    },
  ])(
    "refuses a $portName start that carries no provider snapshot",
    async ({ portName, payload }) => {
      const { BACKGROUND_STREAM_PORT_HANDLERS } = await import("../background-stream")
      const mockPort = createMockPort(portName)
      BACKGROUND_STREAM_PORT_HANDLERS[portName as "stream-text"](mockPort.port as never)

      await mockPort.emitMessage({ type: "start", streamRequestId: "no-snapshot", payload })

      expect(streamTextMock).not.toHaveBeenCalled()
      expect(mockPort.postMessage).toHaveBeenCalledWith({
        type: "error",
        streamRequestId: "no-snapshot",
        error: { message: expect.stringContaining("requires a provider config") },
      })
    },
  )

  it("prefers stream onError root cause and posts error once", async () => {
    getLanguageModelForConfigMock.mockReturnValue("mock-model")
    const rootCause = Object.assign(new Error("Incorrect API key provided"), {
      responseBody: '{"error":{"message":"Incorrect API key provided"}}',
    })

    streamTextMock.mockImplementation(
      (options: { onError?: (event: { error: unknown }) => void }) => {
        options.onError?.({ error: rootCause })
        return {
          stream: (async function* () {})(),
          get output() {
            throw new Error("text stream should not consume output separately")
          },
        }
      },
    )

    const { handleStreamTextPort } = await import("../background-stream")
    const mockPort = createMockPort("stream-text")

    handleStreamTextPort(mockPort.port as never)
    await mockPort.emitMessage({
      type: "start",
      streamRequestId: "req-text-error",
      payload: {
        providerId: PROVIDER_CONFIG.id,
        providerConfig: PROVIDER_CONFIG,
        prompt: "Say hello",
      },
    })

    const errorMessages = mockPort.postMessage.mock.calls
      .map((call) => call[0] as { type: string; error?: unknown })
      .filter((message) => message.type === "error")

    expect(errorMessages).toHaveLength(1)
    expect(errorMessages[0]).toMatchObject({
      type: "error",
      streamRequestId: "req-text-error",
      error: {
        message: "Incorrect API key provided",
      },
    })
    expect(mockPort.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "done" }))
  })

  it("keeps outer catch as fallback for pre-stream errors", async () => {
    getLanguageModelForConfigMock.mockImplementation(() => {
      throw new ProviderSetupError("Model is undefined")
    })
    const { handleStreamTextPort } = await import("../background-stream")
    const mockPort = createMockPort("stream-text")

    handleStreamTextPort(mockPort.port as never)
    await mockPort.emitMessage({
      type: "start",
      streamRequestId: "req-text-pre-stream-error",
      payload: {
        providerId: PROVIDER_CONFIG.id,
        providerConfig: PROVIDER_CONFIG,
        prompt: "Say hello",
      },
    })

    expect(mockPort.postMessage).toHaveBeenCalledWith({
      type: "error",
      streamRequestId: "req-text-pre-stream-error",
      error: {
        message: "Model is undefined",
      },
    })
    expect(mockPort.disconnect).toHaveBeenCalledTimes(1)
  })

  it("treats stream port disconnect aborts as expected cancellation", async () => {
    getLanguageModelForConfigMock.mockReturnValue("mock-model")
    let streamSignal: AbortSignal | undefined

    streamTextMock.mockImplementation((options: { abortSignal?: AbortSignal }) => {
      streamSignal = options.abortSignal
      return {
        stream: {
          [Symbol.asyncIterator]() {
            return {
              async next() {
                await new Promise<void>((_resolve, reject) => {
                  options.abortSignal?.addEventListener("abort", () => {
                    reject(options.abortSignal?.reason ?? new DOMException("aborted", "AbortError"))
                  })
                })
                return { done: true, value: undefined }
              },
            }
          },
        },
        output: new Promise<string>(() => {}),
      }
    })

    // vi.resetModules() brings a fresh logger with the fresh module; capture that one.
    const logs = (await import("@/utils/logging/testing")).captureLogs()
    const { handleStreamTextPort } = await import("../background-stream")
    const mockPort = createMockPort("stream-text")

    handleStreamTextPort(mockPort.port as never)
    const startPromise = mockPort.emitMessage({
      type: "start",
      streamRequestId: "req-text-abort",
      payload: {
        providerId: PROVIDER_CONFIG.id,
        providerConfig: PROVIDER_CONFIG,
        prompt: "Say hello",
      },
    })

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(streamTextMock).toHaveBeenCalledTimes(1)

    mockPort.emitDisconnect()
    await startPromise

    expect(streamSignal?.aborted).toBe(true)
    expect(logs.filter((record) => record.level === "error")).toEqual([])
    expect(mockPort.postMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
      }),
    )
  })

  it("returns error for invalid text start payload and disconnects", async () => {
    const { handleStreamTextPort } = await import("../background-stream")
    const mockPort = createMockPort("stream-text")

    handleStreamTextPort(mockPort.port as never)
    await mockPort.emitMessage({
      type: "start",
      streamRequestId: "req-text-invalid",
      payload: {
        providerId: "   ",
      },
    })

    expect(mockPort.postMessage).toHaveBeenCalledWith({
      type: "error",
      streamRequestId: "req-text-invalid",
      error: { message: "Invalid stream start payload" },
    })
    expect(mockPort.disconnect).toHaveBeenCalledTimes(1)
    expect(getLanguageModelForConfigMock).not.toHaveBeenCalled()
  })

  it("returns error for invalid structured payload and disconnects", async () => {
    const { handleStreamStructuredObjectPort } = await import("../background-stream")

    const emptySchemaPort = createMockPort("stream-structured-object")
    handleStreamStructuredObjectPort(emptySchemaPort.port as never)
    await emptySchemaPort.emitMessage({
      type: "start",
      streamRequestId: "req-structured-empty",
      payload: {
        providerId: PROVIDER_CONFIG.id,
        outputSchema: [],
      },
    })

    expect(emptySchemaPort.postMessage).toHaveBeenCalledWith({
      type: "error",
      streamRequestId: "req-structured-empty",
      error: { message: "Invalid stream start payload" },
    })
    expect(emptySchemaPort.disconnect).toHaveBeenCalledTimes(1)

    const duplicateKeyPort = createMockPort("stream-structured-object")
    handleStreamStructuredObjectPort(duplicateKeyPort.port as never)
    await duplicateKeyPort.emitMessage({
      type: "start",
      streamRequestId: "req-structured-duplicate",
      payload: {
        providerId: PROVIDER_CONFIG.id,
        outputSchema: [
          { name: "score ", type: "number" },
          { name: "score", type: "string" },
        ],
      },
    })

    expect(duplicateKeyPort.postMessage).toHaveBeenCalledWith({
      type: "error",
      streamRequestId: "req-structured-duplicate",
      error: { message: "Invalid stream start payload" },
    })
    expect(duplicateKeyPort.disconnect).toHaveBeenCalledTimes(1)
  })

  it("disconnects an invalid start message without a streamRequestId and cannot post an error", async () => {
    const { handleStreamTextPort } = await import("../background-stream")
    const mockPort = createMockPort("stream-text")

    handleStreamTextPort(mockPort.port as never)
    await mockPort.emitMessage({
      type: "start",
      payload: {
        providerId: PROVIDER_CONFIG.id,
      },
    })

    expect(mockPort.postMessage).not.toHaveBeenCalled()
    expect(mockPort.disconnect).toHaveBeenCalledTimes(1)
  })

  it("ignores ping messages before stream starts", async () => {
    const { handleStreamTextPort } = await import("../background-stream")
    const mockPort = createMockPort("stream-text")

    handleStreamTextPort(mockPort.port as never)
    await mockPort.emitMessage({
      type: "ping",
      streamRequestId: "req-ping",
    })

    expect(mockPort.postMessage).not.toHaveBeenCalled()
    expect(mockPort.disconnect).not.toHaveBeenCalled()
  })

  it("collects a one-shot generation from the ref's own config", async () => {
    getLanguageModelForConfigMock.mockReturnValue("snapshot-model")
    generateTextMock.mockResolvedValue({ text: "  A short summary.  " })

    const { generateTextForProviderRef } = await import("../background-stream")
    const text = await generateTextForProviderRef({
      providerRef: { kind: "local", config: PROVIDER_CONFIG },
      instructions: "Summarize",
      prompt: "Article",
    })

    expect(text).toBe("A short summary.")
    expect(getLanguageModelForConfigMock).toHaveBeenCalledWith(PROVIDER_CONFIG)
    expect(generateTextMock).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "snapshot-model",
        instructions: "Summarize",
        prompt: "Article",
        // Retries belong to the RequestQueue; the SDK must not add its own.
        maxRetries: 0,
      }),
    )
  })
})
