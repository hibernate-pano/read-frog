import type { Config } from "@/types/config/config"
import type { BatchQueueConfig } from "@/types/config/translate"
import type { PromptableProviderRef, SerializableProviderRef } from "@/utils/providers/provider-ref"
import { isLLMProviderConfig } from "@/types/config/provider"
import { getLocalConfig } from "@/utils/config/storage"
import { cleanText } from "@/utils/content/utils"
import { Sha256Hex } from "@/utils/hash"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { getProviderCacheIdentity } from "@/utils/providers/provider-ref"
import {
  getProviderKeyUnavailableReason,
  resolveProviderRefForCapability,
} from "@/utils/providers/provider-registry"
import { getRequestErrorMetaChain } from "@/utils/request/retry-policy"

export interface SubtitlesVideoContext {
  videoTitle: string
  videoDescription?: string | null
  subtitlesTextContent: string
  summary?: string | null
}

/**
 * Which video a session belongs to, as far as caching is concerned: the
 * transcript itself, hashed the way the background keys the summary
 * (`getSubtitlesSummary`). Unlike the page's title and meta description, it
 * reads the same on every visit.
 */
function getSubtitlesTranscriptIdentity(subtitlesTextContent: string): string | undefined {
  const preparedText = cleanText(subtitlesTextContent)
  return preparedText ? Sha256Hex(preparedText) : undefined
}

export function buildSubtitlesSummaryContextHash(
  videoContext: Pick<SubtitlesVideoContext, "subtitlesTextContent">,
  providerRef?: SerializableProviderRef,
): string | undefined {
  const transcriptIdentity = getSubtitlesTranscriptIdentity(videoContext.subtitlesTextContent)
  if (!transcriptIdentity) {
    return undefined
  }

  return Sha256Hex(transcriptIdentity, providerRef ? getProviderCacheIdentity(providerRef) : "")
}

/**
 * Our words for the status a provider failed with, which say what to do; its own message is
 * often long and in English. The status is read down the cause chain, as the retry policy
 * reads it: messaging turns the AI SDK's `APICallError` into a plain error, but keeps its
 * `statusCode`. OpenAI's empty balance is a 429 too, but the retry policy gives it no status
 * (an access denial), so it keeps OpenAI's words rather than "too many requests", which
 * would send the reader to wait.
 */
function getProviderStatusMessage(error: unknown): string | undefined {
  const chain = getRequestErrorMetaChain(error)
  switch (chain.find(({ statusCode }) => statusCode !== undefined)?.statusCode) {
    case 429:
      return i18n.t("subtitles.errors.aiRateLimited")
    case 401:
    case 403:
      return i18n.t("subtitles.errors.aiAuthFailed")
    case 500:
    case 502:
    case 503:
      return i18n.t("subtitles.errors.aiServiceUnavailable")
    default:
      return undefined
  }
}

/**
 * What the reader is shown when a group fails: the provider's own words, with
 * our plain-language reading of an HTTP status in front of them when we have
 * one, and the provider's name so the message is attributable.
 */
export function toFriendlyErrorMessage(
  error: unknown,
  providerRef: SerializableProviderRef,
): string {
  const statusMessage = getProviderStatusMessage(error)
  if (statusMessage) {
    return `${providerRef.config.name}: ${statusMessage}`
  }

  const message = error instanceof Error ? error.message : String(error)
  const friendly =
    message.includes("No Response") || message.includes("Empty response")
      ? i18n.t("subtitles.errors.aiNoResponse")
      : message

  return `${providerRef.config.name}: ${friendly}`
}

export type SubtitlesProviderResolution =
  | { status: "ok"; ref: PromptableProviderRef }
  | { status: "missingApiKey" }
  | { status: "notPromptable" }
  | { status: "none" }

/**
 * The provider subtitles run on. Local only: this build talks to no Read Frog
 * server. A provider that cannot be prompted (a translate-only endpoint) is
 * reported as such rather than returned — the subtitles list is gated on the
 * wider translate capability, so it can legally appear there.
 *
 * A provider with no key on a remote endpoint is not returned either: asking it
 * would only reach the network to be refused. The page path stops at the same
 * question through the same function, so both features agree before any request.
 */
export async function resolveSubtitlesProvider(
  config: Config,
  _task: "lineTranslation" | "summary" | "segmentation",
): Promise<SubtitlesProviderResolution> {
  const resolved = resolveProviderRefForCapability(
    "videoSubtitles",
    config.providersConfig,
    config.videoSubtitles.providerId,
  )
  if (!resolved) {
    return { status: "none" }
  }
  if (!isLLMProviderConfig(resolved.config)) {
    return { status: "notPromptable" }
  }
  if (getProviderKeyUnavailableReason(resolved.config)) {
    return { status: "missingApiKey" }
  }
  return { status: "ok", ref: { kind: "local", config: resolved.config } }
}

/** The ref a resolution gave, or null when there is nothing to prompt. */
export async function resolveSubtitlesProviderRef(
  config: Config,
  task: "lineTranslation" | "summary" | "segmentation",
): Promise<PromptableProviderRef | null> {
  const resolution = await resolveSubtitlesProvider(config, task)
  return resolution.status === "ok" ? resolution.ref : null
}

/**
 * How many cues one group holds. Every provider in this build is an LLM, so the
 * user's batch limits are the only rule; `takeBatch` still cuts the pending
 * list with them, unchanged (ADR-004).
 */
export function getSubtitlesPassLimits(config: Config): BatchQueueConfig {
  return config.videoSubtitles.batchQueueConfig
}

export async function fetchSubtitlesSummary(
  videoContext: SubtitlesVideoContext,
  configOverride?: Config,
  providerRef?: PromptableProviderRef | null,
): Promise<string | null> {
  // Tri-state ref: a session that already resolved passes its ref through —
  // re-resolving could mint a different cache identity mid-session. `null`
  // means the session narrowed to "no promptable provider": skip outright, no
  // message. Omitted means "resolve here" (standalone callers).
  if (providerRef === null) {
    return null
  }

  const config = configOverride ?? (await getLocalConfig())
  if (!config?.pageTranslation.enableAIContentAware) {
    return null
  }

  const ref = providerRef ?? (await resolveSubtitlesProviderRef(config, "summary"))
  if (!ref) {
    return null
  }

  if (!videoContext.videoTitle || !videoContext.subtitlesTextContent) {
    return null
  }

  return await sendMessage("getSubtitlesSummary", {
    videoTitle: videoContext.videoTitle,
    subtitlesContext: videoContext.subtitlesTextContent,
    providerRef: ref,
  })
}
