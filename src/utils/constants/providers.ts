import type {
  APIProviderTypes,
  AllProviderTypes,
  LLMProviderModels,
  ProviderConfig,
  ProvidersConfig,
} from "@/types/config/provider"
import type { Theme } from "@/types/config/theme"
import anthropicDarkLogo from "@/assets/providers/anthropic-dark.svg?url&no-inline"
import anthropicLightLogo from "@/assets/providers/anthropic-light.svg?url&no-inline"
import customProviderLogo from "@/assets/providers/custom-provider.svg?url&no-inline"
import googleDarkLogo from "@/assets/providers/google-dark.svg?url&no-inline"
import googleLightLogo from "@/assets/providers/google-light.svg?url&no-inline"
import ollamaDarkLogo from "@/assets/providers/ollama-dark.svg?url&no-inline"
import ollamaLightLogo from "@/assets/providers/ollama-light.svg?url&no-inline"
import { getUniqueName } from "@/utils/name"

export const DEFAULT_LLM_PROVIDER_MODELS: LLMProviderModels = {
  "openai-compatible": {
    model: "use-custom-model",
    isCustomModel: true,
    customModel: null,
  },
  anthropic: {
    model: "use-custom-model",
    isCustomModel: true,
    customModel: null,
  },
  google: {
    model: "use-custom-model",
    isCustomModel: true,
    customModel: null,
  },
  ollama: {
    model: "use-custom-model",
    isCustomModel: true,
    customModel: null,
  },
}

/**
 * The providers this build ships with. Every one of them is the user's own
 * endpoint: there is no hosted model and no machine-translation service left.
 */
export const OPENAI_COMPATIBLE_PROVIDER_ID = "openai-compatible-default"
export const ANTHROPIC_PROVIDER_ID = "anthropic-default"
export const GOOGLE_PROVIDER_ID = "google-default"

/**
 * A ready-made provider offered as a one-click template in the settings page.
 *
 * Presets are templates, never defaults: none of them is part of
 * `buildFreshDefaultConfig()` (ADR-005). A template only reaches stored config
 * after the user clicks it, which is the user action G1's "no built-in default
 * endpoint" rule asks for. That is why a loopback preset such as Ollama may
 * live here and must never appear in `DEFAULT_PROVIDER_CONFIG_LIST`: a
 * loopback endpoint that is already in the config is a hidden dependency, not
 * a template.
 *
 * This is the single list every add-provider surface reads, including the
 * local-gateway preset MAGPIE adds.
 */
export interface ProviderPreset {
  /** Stable template id, also the seed for the added provider's id. */
  id: string
  label: string
  provider: AllProviderTypes
  baseURL: string
  /** The model to suggest for this endpoint. Empty means "leave it to the user". */
  model: string
  /** Whether the endpoint needs an API key. */
  needsApiKey: boolean
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: "deepseek",
    label: "DeepSeek",
    provider: "openai-compatible",
    baseURL: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    needsApiKey: true,
  },
  {
    id: "siliconflow",
    label: "SiliconFlow",
    provider: "openai-compatible",
    baseURL: "https://api.siliconflow.cn/v1",
    model: "deepseek-ai/DeepSeek-V3",
    needsApiKey: true,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    provider: "openai-compatible",
    baseURL: "https://openrouter.ai/api/v1",
    model: "deepseek/deepseek-chat",
    needsApiKey: true,
  },
  {
    id: "openai",
    label: "OpenAI",
    provider: "openai-compatible",
    baseURL: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    needsApiKey: true,
  },
  {
    id: "ollama",
    label: "Ollama (local)",
    provider: "ollama",
    baseURL: "http://localhost:11434/v1",
    model: "gemma3:4b",
    needsApiKey: false,
  },
  {
    /**
     * MAGPIE's local gateway (ADR-002, case A): a prefilled
     * `openai-compatible` provider, not a provider literal of its own. The
     * gateway needs no API key, and its model list is fetched at settings
     * time, so no model is suggested here.
     *
     * The base URL is fixed without a trailing slash. The cache identity
     * normalizes one away anyway (see `getProviderCacheIdentity`), but a
     * template should hand the form the canonical spelling in the first place.
     * `localhost` is deliberately NOT rewritten to `127.0.0.1`: the two are
     * different strings and the identity must not pretend they are one service.
     */
    id: "magpie-local-gateway",
    label: "MAGPIE 本地网关",
    provider: "openai-compatible",
    baseURL: "http://127.0.0.1:3425/v1",
    model: "",
    needsApiKey: false,
  },
]

export function getProviderPreset(id: string): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((preset) => preset.id === id)
}

/**
 * Turn a template into a provider the user can save. The template's id and
 * label become the provider's id and name, made unique against what is already
 * configured: the providers schema rejects duplicates on both.
 *
 * The provider is saved enabled: the click is the user's explicit choice, and
 * because no preset is in the default config, enabling it here creates no
 * hidden dependency.
 */
export function buildProviderConfigFromPreset(
  preset: ProviderPreset,
  existingProviders: ProvidersConfig = [],
): ProviderConfig {
  const id = getUniqueName(
    preset.id,
    new Set(existingProviders.map((provider) => provider.id)),
    "-",
  )
  const name = getUniqueName(
    preset.label,
    new Set(existingProviders.map((provider) => provider.name)),
  )
  const model = {
    ...DEFAULT_LLM_PROVIDER_MODELS[preset.provider],
    customModel: preset.model,
  }
  const base = {
    id,
    name,
    enabled: true,
    baseURL: preset.baseURL,
    model,
  }

  switch (preset.provider) {
    case "openai-compatible":
      return { ...base, provider: "openai-compatible" }
    case "anthropic":
      return { ...base, provider: "anthropic" }
    case "google":
      return { ...base, provider: "google" }
    case "ollama":
      return { ...base, provider: "ollama" }
    default:
      throw new Error("Unsupported provider preset")
  }
}

/**
 * A brand logo that ships in two fills. The icon is rendered through an
 * `<img>` (and a canvas in content scripts), where CSS `currentColor` cannot
 * reach inside the SVG, so the light and dark glyphs are separate files.
 */
function themeLogo(light: string, dark: string): (theme: Theme) => string {
  return (theme) => (theme === "dark" ? dark : light)
}

export const PROVIDER_ITEMS: Record<
  AllProviderTypes,
  {
    logo: (theme: Theme) => string
    name: string
    website: string
    /**
     * Where someone signs up for or copies this provider's key. Only providers that set it get
     * the "Get API key" button next to the API key field — absent means no button.
     */
    apiKeyUrl?: string
  }
> = {
  "openai-compatible": {
    logo: () => customProviderLogo,
    name: "OpenAI Compatible",
    website: "https://platform.openai.com/docs/api-reference",
  },
  anthropic: {
    logo: themeLogo(anthropicLightLogo, anthropicDarkLogo),
    name: "Anthropic",
    website: "https://console.anthropic.com/settings/keys",
    apiKeyUrl: "https://console.anthropic.com/settings/keys",
  },
  google: {
    logo: themeLogo(googleLightLogo, googleDarkLogo),
    name: "Google Gemini",
    website: "https://aistudio.google.com/app/apikey",
    apiKeyUrl: "https://aistudio.google.com/app/apikey",
  },
  ollama: {
    logo: themeLogo(ollamaLightLogo, ollamaDarkLogo),
    name: "Ollama",
    website: "https://ollama.com",
  },
}

/**
 * The provider configs a fresh install ships. Ollama is deliberately absent:
 * its endpoint is loopback, and a loopback target in the default config is a
 * hidden dependency rather than a template (ADR-005). It lives in
 * `PROVIDER_PRESETS` and only enters the config when the user adds it.
 */
export const DEFAULT_PROVIDER_CONFIG = {
  "openai-compatible": {
    id: OPENAI_COMPATIBLE_PROVIDER_ID,
    name: PROVIDER_ITEMS["openai-compatible"].name,
    enabled: true,
    provider: "openai-compatible",
    baseURL: "https://api.deepseek.com/v1",
    model: {
      ...DEFAULT_LLM_PROVIDER_MODELS["openai-compatible"],
      customModel: "deepseek-chat",
    },
  },
  anthropic: {
    id: ANTHROPIC_PROVIDER_ID,
    name: PROVIDER_ITEMS.anthropic.name,
    enabled: false,
    provider: "anthropic",
    baseURL: "https://api.anthropic.com/v1",
    model: {
      ...DEFAULT_LLM_PROVIDER_MODELS.anthropic,
      customModel: "claude-sonnet-5-5",
    },
  },
  google: {
    id: GOOGLE_PROVIDER_ID,
    name: PROVIDER_ITEMS.google.name,
    enabled: false,
    provider: "google",
    baseURL: "https://generativelanguage.googleapis.com/v1beta",
    model: {
      ...DEFAULT_LLM_PROVIDER_MODELS.google,
      customModel: "gemini-2.5-flash",
    },
  },
} as const satisfies Record<Exclude<AllProviderTypes, "ollama">, ProviderConfig>

/**
 * Headers a provider is always called with, merged over whatever the user set. The user may add
 * headers alongside these but cannot drop or rewrite them, and they never enter stored config.
 */
export const FORCED_PROVIDER_HEADERS: Partial<Record<AllProviderTypes, Record<string, string>>> = {
  // Anthropic's API refuses direct browser calls without this header, so it is
  // not a default the user can outgrow: it used to sit with the editable ones,
  // where adding any header of your own dropped it and broke every request.
  anthropic: {
    "anthropic-dangerous-direct-browser-access": "true",
  },
}

export const PROVIDER_URL_PLACEHOLDERS: Partial<Record<APIProviderTypes, string>> = {
  "openai-compatible": "https://api.deepseek.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  google: "https://generativelanguage.googleapis.com/v1beta",
  ollama: "http://localhost:11434/v1",
}

/**
 * The providers a fresh install starts with. The OpenAI-compatible one is the
 * one the user configures; the rest start disabled, because they only work
 * once their own key is there.
 *
 * Every entry here is an external, non-loopback endpoint: presets such as
 * Ollama stay in `PROVIDER_PRESETS` until the user adds one (ADR-005).
 */
export const DEFAULT_PROVIDER_CONFIG_LIST: ProvidersConfig = [
  DEFAULT_PROVIDER_CONFIG["openai-compatible"],
  { ...DEFAULT_PROVIDER_CONFIG.anthropic, enabled: false },
  { ...DEFAULT_PROVIDER_CONFIG.google, enabled: false },
]

/**
 * A fresh copy of the default provider list. Storage hands out a deep clone
 * anyway, but a caller that mutates what it gets back — the options form does —
 * must not be able to reach into the shared `DEFAULT_PROVIDER_CONFIG` objects.
 */
export function buildDefaultProviderConfigList(): ProvidersConfig {
  return DEFAULT_PROVIDER_CONFIG_LIST.map((provider) => ({
    ...provider,
    ...("model" in provider && { model: { ...provider.model } }),
  })) as ProvidersConfig
}

export const TRANSLATE_PROVIDER_ITEMS = PROVIDER_ITEMS

export const LLM_PROVIDER_ITEMS = PROVIDER_ITEMS

export const API_PROVIDER_ITEMS = PROVIDER_ITEMS

export function getProviderItemName(providerType: APIProviderTypes): string {
  return PROVIDER_ITEMS[providerType].name
}

export const PROVIDER_GROUPS = {
  compatibleProviders: {
    types: ["openai-compatible"] as const,
    tutorialSlug: "openai-compatible-providers",
  },
  dedicatedProviders: {
    types: ["anthropic", "google"] as const,
    tutorialSlug: "built-in-providers",
  },
  localProviders: {
    types: ["ollama"] as const,
    tutorialSlug: "built-in-providers",
  },
} as const satisfies Record<string, { types: readonly APIProviderTypes[]; tutorialSlug: string }>

export const SPECIFIC_TUTORIAL_PROVIDER_TYPES = [
  "ollama",
] as const satisfies readonly APIProviderTypes[]
