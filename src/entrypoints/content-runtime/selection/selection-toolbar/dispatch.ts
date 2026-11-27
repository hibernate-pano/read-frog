import type { SelectionToolbarTranslateRequestSlice } from "./atoms"
import type { BackgroundTextStreamSnapshot, ThinkingSnapshot } from "@/types/background-stream"
import type { Config } from "@/types/config/config"
import type { LLMProviderConfig } from "@/types/config/provider"
import type { SelectionPromptContext } from "@/utils/prompts/selection-context"
import type { PromptableProviderRef } from "@/utils/providers/provider-ref"
import type { SelectionTranslationProviderRef } from "@/utils/providers/provider-registry"
import { LANGUAGE_ENGLISH_NAMES } from "@read-frog/definitions"
import { isLLMProviderConfig, isTranslateProviderConfig } from "@/types/config/provider"
import { streamBackgroundText } from "@/utils/content-script/background-stream-client"
import { resolveGlossaryTermsFromCache } from "@/utils/glossary/active-matcher"
import { getOrCreateWebPageContext } from "@/utils/host/translate/webpage-context"
import { getOrGenerateWebPageSummary } from "@/utils/host/translate/webpage-summary"
import { getTranslatePromptFromConfig } from "@/utils/prompts/translate"
import { resolveModelId } from "@/utils/providers/model-id"
import { getProviderOptionsWithOverride } from "@/utils/providers/options"
import {
  getProviderUnavailableReason,
  resolveProviderRefForCapability,
} from "@/utils/providers/provider-registry"

// How a selection gets translated in this build: the user's own LLM provider,
// streamed. Either caller passes the paragraph(s) the selection sits in, so a
// word is rendered with the sense it has there.

/**
 * Page context for the selection prompt. `summaryProviderRef` is the provider
 * the (cached, smart-context-gated) page summary runs on; pass null to skip the
 * summary while keeping the raw context.
 */
export async function getSelectionWebPagePromptContext(
  summaryProviderRef: PromptableProviderRef | null,
  enableAIContentAware: boolean,
) {
  const webPageContext = await getOrCreateWebPageContext()
  if (!webPageContext) {
    return undefined
  }

  const webSummary = summaryProviderRef
    ? await getOrGenerateWebPageSummary(webPageContext, summaryProviderRef, enableAIContentAware)
    : null
  return {
    webTitle: webPageContext.webTitle,
    webDescription: webPageContext.webDescription,
    webContent: webPageContext.webContent,
    webSummary: webSummary ?? undefined,
  }
}

export async function translateWithTextStream({
  preparedText,
  providerId,
  providerConfig,
  translateRequest,
  selectionContext,
  onChunk,
  registerAbortController,
}: {
  preparedText: string
  providerId: string
  providerConfig: LLMProviderConfig
  translateRequest: SelectionToolbarTranslateRequestSlice
  /** The paragraph(s) the selection sits in; see utils/prompts/selection-context.ts. */
  selectionContext?: SelectionPromptContext
  onChunk: (data: BackgroundTextStreamSnapshot) => void
  registerAbortController: (abortController: AbortController) => void
}) {
  const targetLangName = LANGUAGE_ENGLISH_NAMES[translateRequest.language.targetCode]
  const modelName = resolveModelId(providerConfig.model)
  const providerOptions = getProviderOptionsWithOverride(
    modelName ?? "",
    providerConfig.provider,
    providerConfig.providerOptions,
  )
  const temperature = providerConfig.temperature
  const abortController = new AbortController()
  registerAbortController(abortController)

  const throwIfAborted = () => {
    if (abortController.signal.aborted) {
      throw new DOMException("aborted", "AbortError")
    }
  }

  const webPageContext = await getSelectionWebPagePromptContext(
    { kind: "local", config: providerConfig },
    translateRequest.enableAIContentAware,
  )
  throwIfAborted()

  // Read from the already-compiled matcher — no await on this path. See
  // `resolveGlossaryTermsFromCache`.
  const glossaryTerms = resolveGlossaryTermsFromCache(
    preparedText,
    translateRequest.glossaryEnabled,
    translateRequest.language.targetCode,
  )

  const { systemPrompt, prompt } = getTranslatePromptFromConfig(
    { customPromptsConfig: translateRequest.customPromptsConfig },
    targetLangName,
    preparedText,
    {
      ...(webPageContext
        ? {
            context: {
              webTitle: webPageContext.webTitle,
              webDescription: webPageContext.webDescription,
              webContent: webPageContext.webContent,
              webSummary: webPageContext.webSummary,
            },
          }
        : {}),
      glossaryTerms,
      selectionContext,
    },
  )

  const translatedText = await streamBackgroundText(
    {
      providerId,
      // The background builds the model from this snapshot instead of looking
      // one up by id, so the config has to travel with the request.
      providerConfig,
      instructions: systemPrompt,
      prompt,
      providerOptions,
      temperature,
    },
    {
      signal: abortController.signal,
      onChunk,
    },
  )

  return translatedText
}

/**
 * Why the configured provider cannot translate a selection right now, or
 * `null` when it can.
 *
 * The capability resolver returns nothing for a provider that is switched off,
 * so "no ref" alone cannot say which fix the reader needs. The reason comes
 * from the same rule the page path uses (`validateTranslationConfigAndToast`):
 * a provider that is still configured but disabled keeps its id, and the fix is
 * to enable it, not to add a new one.
 */
export function checkSelectionTranslateProvider(
  providersConfig: Config["providersConfig"],
  providerId: string,
): "providerUnavailable" | "providerDisabled" | null {
  if (resolveProviderRefForCapability("selectionTranslation", providersConfig, providerId)) {
    return null
  }

  return getProviderUnavailableReason(providersConfig, providerId) === "disabled"
    ? "providerDisabled"
    : "providerUnavailable"
}

/**
 * Translates a selection on the configured provider and resolves with the
 * finished text. It always streams: `onChunk` sees the stream, and the result
 * is its final output and thinking.
 */
export async function translateSelection({
  preparedText,
  provider,
  translateRequest,
  selectionContext,
  onChunk,
  registerAbortController,
}: {
  preparedText: string
  provider: SelectionTranslationProviderRef
  translateRequest: SelectionToolbarTranslateRequestSlice
  selectionContext?: SelectionPromptContext
  onChunk?: (data: BackgroundTextStreamSnapshot) => void
  registerAbortController: (abortController: AbortController) => void
}): Promise<{ output: string; thinking: ThinkingSnapshot | null }> {
  const handleChunk = onChunk ?? (() => {})
  if (!isTranslateProviderConfig(provider.config)) {
    throw new Error("The configured provider cannot translate a selection.")
  }
  if (!isLLMProviderConfig(provider.config)) {
    throw new Error("The configured provider cannot be prompted for text.")
  }

  const providerConfig = provider.config
  return translateWithTextStream({
    preparedText,
    providerId: providerConfig.id,
    providerConfig,
    translateRequest,
    selectionContext,
    onChunk: handleChunk,
    registerAbortController,
  })
}
