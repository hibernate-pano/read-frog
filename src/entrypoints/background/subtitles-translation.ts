import type { SubtitlePromptContext } from "@/types/content"
import { LANGUAGE_ENGLISH_NAMES } from "@read-frog/definitions"
import { isLLMProviderConfig } from "@/types/config/provider"
import { normalizeLanguageConfig } from "@/utils/config/languages"
import { cleanText } from "@/utils/content/utils"
import { Sha256Hex } from "@/utils/hash"
import { aiTranslateSubtitleGroup } from "@/utils/host/translate/api/ai-group"
import { normalizePromptContextValue } from "@/utils/host/translate/translate-text"
import { createLogger } from "@/utils/logging/logger"
import { onMessage, sendMessage } from "@/utils/message"
import { getSubtitleGroupPrompt } from "@/utils/prompts/subtitles"
import {
  canProviderRefGenerateText,
  getProviderCacheIdentity,
} from "@/utils/providers/provider-ref"
import { getOrGenerateTranslationContextSummary } from "./translation-context-summary"
import {
  createSubtitlesTranslationQueue,
  getBatchExtraTimeoutMs,
  getLocalProviderConfig,
} from "./translation-queues"

const log = createLogger("background/subtitles-translation")

/** Register handlers synchronously while queue initialization runs in the background. */
export function setupSubtitlesTranslationHandlers(): void {
  const queuePromise = createSubtitlesTranslationQueue()

  onMessage("translateSubtitleGroup", async (message) => {
    const requestQueue = await queuePromise
    const { data, sender } = message

    const providerConfig = getLocalProviderConfig(data.providerRef)
    if (!providerConfig || !isLLMProviderConfig(providerConfig)) {
      // The content script picks the provider from the subtitle settings, which
      // only offer promotable ones; a message that gets here is from a stale tab.
      throw new Error("Subtitle translation needs a provider that can be prompted")
    }

    const cues = data.cues
    const requestedIds = new Set(cues.map((cue) => cue.id))
    const langConfig = normalizeLanguageConfig(data.langConfig)
    const targetLangName = LANGUAGE_ENGLISH_NAMES[langConfig.targetCode] ?? langConfig.targetCode
    const context: SubtitlePromptContext = {
      webTitle: normalizePromptContextValue(data.webTitle),
      webDescription: normalizePromptContextValue(data.webDescription),
      videoSummary: normalizePromptContextValue(data.summary),
    }

    const prompts = getSubtitleGroupPrompt({
      targetLangName,
      cues,
      previousContext: data.previousContext,
      context,
      glossaryTerms: data.glossaryTerms,
    })

    // What the queue dedupes on: the same group asked twice while the first is
    // still in flight must not pay twice. This is NOT the group cache key and
    // writes nothing — M1's grouped path does not cache (ADR-004).
    const groupHash = Sha256Hex(
      getProviderCacheIdentity(data.providerRef),
      langConfig.sourceCode,
      langConfig.targetCode,
      prompts.systemPrompt,
      prompts.prompt,
      `glossaryRevision:${data.glossaryRevision ?? 0}`,
    )

    const tabId = sender?.tab?.id
    const totalCharacters = cues.reduce((sum, cue) => sum + cue.text.length, 0)

    const thunk = (signal?: AbortSignal) =>
      aiTranslateSubtitleGroup(providerConfig, prompts, requestedIds, {
        signal,
        onItems: (items) => {
          if (tabId === undefined) return
          // The tab may have navigated away mid-group; its own bookkeeping
          // discards items for a session it no longer runs.
          void sendMessage("subtitleGroupItems", { requestId: data.requestId, items }, tabId).catch(
            (error) => {
              log.debug("Could not push subtitle items to the tab", { error })
            },
          )
        },
      })

    return await requestQueue.enqueue(thunk, data.scheduleAt, groupHash, undefined, {
      extraTimeoutMs: getBatchExtraTimeoutMs(totalCharacters),
    })
  })

  onMessage("getSubtitlesSummary", async (message) => {
    const requestQueue = await queuePromise
    const { videoTitle, subtitlesContext, providerRef } = message.data

    // Guarded on both sides: the content script should not send this for a
    // provider with no model to prompt, and the queue must not admit a task
    // that can only throw if it does.
    if (!videoTitle || !subtitlesContext || !canProviderRefGenerateText(providerRef)) {
      return null
    }

    return await getOrGenerateTranslationContextSummary({
      title: videoTitle,
      textContent: subtitlesContext,
      providerRef,
      // Deliberately without the title, matching the previous key: a video's
      // transcript identifies it, and including a title that players mutate
      // would miss the cache on every re-render.
      cacheKeyParts: [Sha256Hex(cleanText(subtitlesContext))],
      requestQueue,
    })
  })
}
