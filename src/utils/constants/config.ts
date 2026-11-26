import type { Config } from "@/types/config/config"
import type { FloatingButtonSide } from "@/types/config/floating-button"
import type { PageTranslateRange } from "@/types/config/translate"
import { DEFAULT_GLOSSARY_CONFIG } from "./glossary"
import { DEFAULT_NODE_TRANSLATION_SHORTCUT_KEY } from "./hotkeys"
import {
  DEFAULT_SUBTITLE_TRANSLATE_PROMPTS_CONFIG,
  DEFAULT_TRANSLATE_PROMPTS_CONFIG,
} from "./prompt"
import {
  buildDefaultProviderConfigList,
  DEFAULT_PROVIDER_CONFIG_LIST,
  OPENAI_COMPATIBLE_PROVIDER_ID,
} from "./providers"
import { DEFAULT_SELECTION_OVERLAY_OPACITY } from "./selection"
import {
  DEFAULT_BACKGROUND_OPACITY,
  DEFAULT_DISPLAY_MODE,
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SCALE,
  DEFAULT_FONT_WEIGHT,
  DEFAULT_SUBTITLE_COLOR,
  DEFAULT_SUBTITLE_GROUP_MAX_CHARACTERS,
  DEFAULT_SUBTITLE_GROUP_SIZE,
  DEFAULT_SUBTITLE_POSITION,
  DEFAULT_SUBTITLES_TOGGLE_SHORTCUT_KEY,
  DEFAULT_TRANSLATION_POSITION,
} from "./subtitles"
import {
  DEFAULT_AUTO_TRANSLATE_SHORTCUT_KEY,
  DEFAULT_BATCH_CONFIG,
  DEFAULT_MIN_CHARACTERS_PER_NODE,
  DEFAULT_MIN_WORDS_PER_NODE,
  DEFAULT_PRELOAD_MARGIN,
  DEFAULT_PRELOAD_THRESHOLD,
  DEFAULT_REQUEST_CAPACITY,
  DEFAULT_REQUEST_RATE,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_SELECTION_TRANSLATION_SHORTCUT_KEY,
  DEFAULT_TRANSLATION_MODE_SHORTCUT_KEY,
} from "./translate"
import { DEFAULT_TRANSLATION_HUB_SHORTCUT_KEY } from "./translation-hub"
import { TRANSLATION_NODE_STYLE_ON_INSTALLED } from "./translation-node-style"

export { CONFIG_STORAGE_KEY } from "./config-storage-key"

export const THEME_STORAGE_KEY = "theme"
export const DEFAULT_DETECTED_CODE = "en" as const

/**
 * The config schema version. v132 strips the sections this build no longer has
 * (TTS, custom actions, the translation hub's hosted side, the side panel, site
 * rules, the hosted Built-in AI) — see migration-scripts/v131-to-v132.ts.
 */
export const CONFIG_SCHEMA_VERSION = 132

export const DEFAULT_FLOATING_BUTTON_POSITION = 0.66
export const DEFAULT_FLOATING_BUTTON_SIDE: FloatingButtonSide = "right"

/**
 * Every provider id in the default config points at the one provider a fresh
 * install ships enabled — the user's own OpenAI-compatible endpoint. A config
 * whose provider id names a provider that is not in `providersConfig` fails the
 * schema, and a failed parse falls back to this very object, so a default that
 * pointed at a provider that does not exist would wipe the user's settings on
 * every start. See `configSchema`'s `.superRefine`.
 */
export const DEFAULT_CONFIG: Config = {
  language: {
    sourceCode: "auto",
    targetCode: "zh-Hans",
    level: "intermediate",
  },
  providersConfig: DEFAULT_PROVIDER_CONFIG_LIST,
  pageTranslation: {
    enabled: true,
    providerId: OPENAI_COMPATIBLE_PROVIDER_ID,
    mode: "bilingual",
    modeShortcut: DEFAULT_TRANSLATION_MODE_SHORTCUT_KEY,
    node: {
      enabled: false,
      hotkey: "control",
      shortcut: DEFAULT_NODE_TRANSLATION_SHORTCUT_KEY,
      forceRetranslation: false,
    },
    page: {
      range: "all",
      translateTitle: true,
      autoTranslatePatterns: ["*.news.ycombinator.com"],
      neverAutoTranslatePatterns: [],
      autoTranslateLanguages: [],
      shortcut: DEFAULT_AUTO_TRANSLATE_SHORTCUT_KEY,
      preload: {
        margin: DEFAULT_PRELOAD_MARGIN,
        threshold: DEFAULT_PRELOAD_THRESHOLD,
      },
      minCharactersPerNode: DEFAULT_MIN_CHARACTERS_PER_NODE,
      minWordsPerNode: DEFAULT_MIN_WORDS_PER_NODE,
      enableTargetLanguageSkip: true,
      skipLanguages: [],
    },
    enableAIContentAware: false,
    customPromptsConfig: DEFAULT_TRANSLATE_PROMPTS_CONFIG,
    requestQueueConfig: {
      capacity: DEFAULT_REQUEST_CAPACITY,
      rate: DEFAULT_REQUEST_RATE,
      timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
    },
    batchQueueConfig: {
      maxCharactersPerBatch: DEFAULT_BATCH_CONFIG.maxCharactersPerBatch,
      maxItemsPerBatch: DEFAULT_BATCH_CONFIG.maxItemsPerBatch,
    },
    translationNodeStyle: {
      preset: TRANSLATION_NODE_STYLE_ON_INSTALLED,
      isCustom: false,
      customCSS: null,
    },
  },
  languageDetection: {
    mode: "basic",
  },
  floatingButton: {
    enabled: true,
    position: DEFAULT_FLOATING_BUTTON_POSITION,
    side: DEFAULT_FLOATING_BUTTON_SIDE,
    disabledFloatingButtonPatterns: [],
    clickAction: "translate",
    locked: false,
  },
  selectionToolbar: {
    enabled: true,
    disabledSelectionToolbarPatterns: [],
    opacity: DEFAULT_SELECTION_OVERLAY_OPACITY,
    placement: "followDirection",
    features: {
      translate: {
        enabled: true,
        providerId: OPENAI_COMPATIBLE_PROVIDER_ID,
        shortcut: DEFAULT_SELECTION_TRANSLATION_SHORTCUT_KEY,
      },
    },
  },
  contextMenu: {
    enabled: true,
  },
  inputTranslation: {
    enabled: true,
    providerId: OPENAI_COMPATIBLE_PROVIDER_ID,
    fromLang: "targetCode",
    toLang: "sourceCode",
    enableCycle: false,
    timeThreshold: 300,
  },
  videoSubtitles: {
    enabled: true,
    platforms: {
      youtube: "manual",
      xcom: "manual",
      netflix: "manual",
      bilibili: "manual",
      udemy: "manual",
      edx: "manual",
      generic: "manual",
    },
    toggleShortcut: DEFAULT_SUBTITLES_TOGGLE_SHORTCUT_KEY,
    providerId: OPENAI_COMPATIBLE_PROVIDER_ID,
    style: {
      displayMode: DEFAULT_DISPLAY_MODE,
      translationPosition: DEFAULT_TRANSLATION_POSITION,
      main: {
        fontFamily: DEFAULT_FONT_FAMILY,
        fontScale: DEFAULT_FONT_SCALE,
        color: DEFAULT_SUBTITLE_COLOR,
        fontWeight: DEFAULT_FONT_WEIGHT,
      },
      translation: {
        fontFamily: DEFAULT_FONT_FAMILY,
        fontScale: DEFAULT_FONT_SCALE,
        color: DEFAULT_SUBTITLE_COLOR,
        fontWeight: DEFAULT_FONT_WEIGHT,
      },
      container: {
        backgroundOpacity: DEFAULT_BACKGROUND_OPACITY,
      },
      customCSS: null,
    },
    aiSegmentation: false,
    pauseOnHover: false,
    requestQueueConfig: {
      capacity: DEFAULT_REQUEST_CAPACITY,
      rate: DEFAULT_REQUEST_RATE,
      timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
    },
    // Subtitles group their cues (design §4.3): 8 per request, with room for
    // two lines that each run long. Page translation keeps the smaller default.
    batchQueueConfig: {
      maxCharactersPerBatch: DEFAULT_SUBTITLE_GROUP_MAX_CHARACTERS,
      maxItemsPerBatch: DEFAULT_SUBTITLE_GROUP_SIZE,
    },
    customPromptsConfig: DEFAULT_SUBTITLE_TRANSLATE_PROMPTS_CONFIG,
    position: DEFAULT_SUBTITLE_POSITION,
  },
  siteControl: {
    mode: "blacklist",
    blacklistPatterns: [],
    whitelistPatterns: [],
  },
  // The built-in rules still ship and still filter the DOM; a fresh install
  // has no rules of its own and disables none of the built-in ones. An
  // existing install keeps both lists through the v132 migration.
  siteRules: {
    userRules: [],
    disabledBuiltInRules: [],
  },
  uiLanguage: "auto",
  translationHub: {
    enabled: true,
    shortcut: DEFAULT_TRANSLATION_HUB_SHORTCUT_KEY,
    selectedProviderIds: null,
    sourceCode: null,
    targetCode: null,
    promptId: null,
  },
  glossary: { ...DEFAULT_GLOSSARY_CONFIG },
  useOnlyMyKey: { enabled: true },
}

/**
 * A fresh install starts with the user's own OpenAI-compatible provider and
 * nothing else: no hosted model, no machine-translation fallback. The user
 * fills in their own base URL, key and model, and everything — page
 * translation, selections, video subtitles and input translation — runs on it.
 */
export function buildFreshDefaultConfig(): Config {
  return {
    ...DEFAULT_CONFIG,
    providersConfig: buildDefaultProviderConfigList(),
  }
}

export const PAGE_TRANSLATE_RANGE_ITEMS: Record<PageTranslateRange, { label: string }> = {
  main: { label: "Main" },
  all: { label: "All" },
}
