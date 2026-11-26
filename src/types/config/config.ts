import { langLevel } from "@read-frog/definitions"
import { z } from "zod"
import {
  FEATURE_KEYS,
  FEATURE_PROVIDER_DEFS,
  getEffectiveProviderId,
} from "@/utils/constants/feature-providers"
import {
  MAX_SELECTION_OVERLAY_OPACITY,
  MIN_SELECTION_OVERLAY_OPACITY,
} from "@/utils/constants/selection"
import { DEFAULT_TRANSLATION_HUB_SHORTCUT_KEY } from "@/utils/constants/translation-hub"
import {
  doesProviderSupportsCapability,
  getProviderIdsForCapability,
} from "@/utils/providers/provider-registry"
import { floatingButtonSchema } from "./floating-button"
import { glossaryConfigSchema } from "./glossary"
import { languageDetectionConfigSchema } from "./language-detection"
import { storedLanguageTagSchema } from "./language-tag"
import { providersConfigSchema } from "./provider"
import { storedProviderIdListSchema, storedProviderIdSchema } from "./provider-id"
import { selectionToolbarFeatureSchema, selectionToolbarPlacementSchema } from "./selection-toolbar"
import { shortcutSchema } from "./shortcut"
import { siteRulesConfigSchema } from "./site-rules"
import { videoSubtitlesSchema } from "./subtitles"
import { translateConfigSchema } from "./translate"

// Language schema
const languageSchema = z.object({
  sourceCode: storedLanguageTagSchema.or(z.literal("auto")),
  targetCode: storedLanguageTagSchema,
  level: langLevel,
})

// Text selection toolbar schema: the minimal overlay — select, pop up, read the
// translation. Nothing else rides on it any more.
const selectionToolbarSchema = z.object({
  enabled: z.boolean(),
  disabledSelectionToolbarPatterns: z.array(z.string()),
  opacity: z.number().min(MIN_SELECTION_OVERLAY_OPACITY).max(MAX_SELECTION_OVERLAY_OPACITY),
  // `.default()` lets a config stored before v128 parse in UI contexts that load
  // ahead of the background migration.
  placement: selectionToolbarPlacementSchema.default("followDirection"),
  features: z.object({
    translate: selectionToolbarFeatureSchema,
  }),
})

// Translation Hub schema. `.default()` mirrors `uiLanguageSchema`: it lets a
// config stored before this field existed still parse in UI contexts that load
// ahead of the background migration.
const translationHubSchema = z
  .object({
    enabled: z.boolean().default(true),
    shortcut: shortcutSchema,
    selectedProviderIds: storedProviderIdListSchema.nullable().default(null),
    sourceCode: storedLanguageTagSchema.or(z.literal("auto")).nullable().default(null),
    targetCode: storedLanguageTagSchema.nullable().default(null),
    promptId: z.string().min(1).nullable().default(null),
  })
  .default({
    enabled: true,
    shortcut: DEFAULT_TRANSLATION_HUB_SHORTCUT_KEY,
    selectedProviderIds: null,
    sourceCode: null,
    targetCode: null,
    promptId: null,
  })

// context menu schema
const contextMenuSchema = z.object({
  enabled: z.boolean(),
})

// input translation language selector: 'sourceCode', 'targetCode', or fixed language code
const inputTranslationLangSchema = z.union([
  z.literal("sourceCode"),
  z.literal("targetCode"),
  storedLanguageTagSchema,
])

// input translation schema (triple-space trigger)
const inputTranslationSchema = z.object({
  enabled: z.boolean(),
  providerId: storedProviderIdSchema,
  fromLang: inputTranslationLangSchema,
  toLang: inputTranslationLangSchema,
  enableCycle: z.boolean(),
  timeThreshold: z.number().min(100).max(1000),
})

// Export types for use in components
export type InputTranslationLang = z.infer<typeof inputTranslationLangSchema>

// site control schema
const siteControlSchema = z.object({
  mode: z.enum(["blacklist", "whitelist"]),
  blacklistPatterns: z.array(z.string()),
  whitelistPatterns: z.array(z.string()),
})

/**
 * "只用我的 Key" — the master switch.
 *
 * With it on, the four translation features (page, selection, subtitles, input)
 * all run on the user's own provider and the UI offers no other choice. It is
 * on by default: this build has no other provider to offer.
 */
const useOnlyMyKeySchema = z
  .object({
    enabled: z.boolean(),
  })
  .default({ enabled: true })

// Interface language for the extension UI, independent of the browser language.
// "auto" follows the browser UI language; explicit values are the supported locales.
// MUST stay in sync with SUPPORTED_UI_LOCALES in `@/utils/i18n/resources` and `src/locales/`.
// `.default("auto")` is load-bearing: it lets configs stored before this field existed still
// parse successfully, avoiding the destructive fallback-to-DEFAULT_CONFIG path in
// `writeConfigAtom` / `initializeConfig` during the upgrade window.
const uiLanguageSchema = z.enum(["auto", "en", "zh-CN"]).default("auto")
export type UiLanguage = z.infer<typeof uiLanguageSchema>

// Complete config schema
export const configSchema = z
  .object({
    language: languageSchema,
    providersConfig: providersConfigSchema,
    pageTranslation: translateConfigSchema,
    languageDetection: languageDetectionConfigSchema,
    floatingButton: floatingButtonSchema,
    selectionToolbar: selectionToolbarSchema,
    contextMenu: contextMenuSchema,
    inputTranslation: inputTranslationSchema,
    videoSubtitles: videoSubtitlesSchema,
    siteControl: siteControlSchema,
    // No editor for these any more, but an existing config keeps the rules the
    // user wrote and the built-in rules they disabled: dropping the section
    // would silently re-enable a rule that once broke a site for them.
    siteRules: siteRulesConfigSchema,
    uiLanguage: uiLanguageSchema,
    translationHub: translationHubSchema,
    glossary: glossaryConfigSchema,
    useOnlyMyKey: useOnlyMyKeySchema,
  })
  .superRefine((data, ctx) => {
    for (const featureKey of FEATURE_KEYS) {
      const def = FEATURE_PROVIDER_DEFS[featureKey]
      // The provider a feature really runs on: with "只用我的 Key" on, that is
      // the user's own primary provider, whatever the stored per-feature id
      // says. Judging the stored id instead would fail a config whose feature
      // still points at a provider this build no longer has — and a failed
      // parse wipes the user's settings.
      const providerId = getEffectiveProviderId(data, featureKey)

      if (
        !doesProviderSupportsCapability(featureKey, data.providersConfig, providerId, {
          requireEnable: true,
        })
      ) {
        ctx.addIssue({
          code: "invalid_value",
          values: getProviderIdsForCapability(featureKey, data.providersConfig, {
            requireEnable: true,
          }),
          message: `Invalid provider id "${providerId}".`,
          path: [...def.configPath],
        })
        continue
      }
    }

    // Validate languageDetection: when mode is "llm", providerId must be a valid enabled LLM provider
    if (data.languageDetection.mode === "llm") {
      const ldProviderId = data.languageDetection.providerId
      if (!ldProviderId) {
        ctx.addIssue({
          code: "custom",
          message: `Language detection mode is "llm" but no providerId is configured.`,
          path: ["languageDetection", "providerId"],
        })
      } else if (
        !doesProviderSupportsCapability("languageDetection", data.providersConfig, ldProviderId, {
          requireEnable: true,
        })
      ) {
        ctx.addIssue({
          code: "invalid_value",
          values: getProviderIdsForCapability("languageDetection", data.providersConfig, {
            requireEnable: true,
          }),
          message: `Invalid provider id "${ldProviderId}".`,
          path: ["languageDetection", "providerId"],
        })
      }
    }
  })

export type Config = z.infer<typeof configSchema>
