import type {
  BackgroundStreamResponseMap,
  BackgroundStreamStructuredObjectSerializablePayload,
  BackgroundStreamTextSerializablePayload,
} from "@/types/background-stream"
import { BACKGROUND_STREAM_PORTS } from "@/types/background-stream"
import { createPortStreamPromise } from "./port-streaming"

export interface ContentScriptStreamOptions<TResponse = string> {
  signal?: AbortSignal
  onChunk?: (data: TResponse) => void
  keepAliveIntervalMs?: number
}

/**
 * `providerConfig` is required on the payload even though the background's
 * runtime parser still accepts a message without one: that leniency is for a
 * content script from an older version. A sender in this build always has the
 * config in hand — the background builds the model from it, so a request
 * without one fails before any HTTP call.
 */
export function streamBackgroundText(
  serializablePayload: BackgroundStreamTextSerializablePayload,
  options: ContentScriptStreamOptions<BackgroundStreamResponseMap["streamText"]> = {},
) {
  return createPortStreamPromise<BackgroundStreamResponseMap["streamText"]>(
    BACKGROUND_STREAM_PORTS.streamText,
    serializablePayload,
    options,
  )
}

export function streamBackgroundStructuredObject(
  serializablePayload: BackgroundStreamStructuredObjectSerializablePayload,
  options: ContentScriptStreamOptions<BackgroundStreamResponseMap["streamStructuredObject"]> = {},
) {
  return createPortStreamPromise<BackgroundStreamResponseMap["streamStructuredObject"]>(
    BACKGROUND_STREAM_PORTS.streamStructuredObject,
    serializablePayload,
    options,
  )
}
