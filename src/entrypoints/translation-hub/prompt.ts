import type { Config } from "@/types/config/config"
import {
  BUILT_IN_PAGE_TRANSLATE_PROMPTS,
  DEFAULT_TRANSLATE_PROMPT_ID,
  PRECISION_REWRITE_TRANSLATE_PROMPT_ID,
} from "@/utils/constants/prompt"
import { i18n } from "@/utils/i18n"

type PagePrompts = Config["pageTranslation"]["customPromptsConfig"]

export function getHubPromptConfig(promptId: string, pagePrompts: PagePrompts): PagePrompts {
  const valid =
    Object.hasOwn(BUILT_IN_PAGE_TRANSLATE_PROMPTS, promptId) ||
    pagePrompts.patterns.some((pattern) => pattern.id === promptId)

  return {
    promptId: valid ? promptId : DEFAULT_TRANSLATE_PROMPT_ID,
    patterns: pagePrompts.patterns,
  }
}

export interface HubPromptItem {
  value: string
  label: string
}

/**
 * The prompts the hub offers: the two the code owns, plus whatever the reader
 * wrote themselves. The prompt configurator is gone from this build, so a
 * custom pattern can only be one carried over from before — but it still
 * works, and it still belongs in the list.
 */
export function getHubPromptItems(patterns: PagePrompts["patterns"]): HubPromptItem[] {
  const builtIn = Object.values(BUILT_IN_PAGE_TRANSLATE_PROMPTS).map((prompt) => ({
    value: prompt.id,
    label:
      prompt.id === PRECISION_REWRITE_TRANSLATE_PROMPT_ID
        ? i18n.t("options.translation.personalizedPrompts.builtInPrompts.precisionRewrite.name")
        : i18n.t("options.translation.personalizedPrompts.default"),
  }))

  return [...builtIn, ...patterns.map((pattern) => ({ value: pattern.id, label: pattern.name }))]
}
