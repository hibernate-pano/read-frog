import type {
  APIProviderTypes,
  AllProviderTypes,
  LLMProviderModels,
  ProviderConfig,
  ProvidersConfig,
} from "@/types/config/provider"
import type { Theme } from "@/types/config/theme"
import customProviderLogo from "@/assets/providers/custom-provider.svg?url&no-inline"
import { getLobeIconsCDNUrlFn } from "../logo"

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
export const OLLAMA_PROVIDER_ID = "ollama-default"

/**
 * Ready-made base URLs, offered as one-click templates in the provider form.
 * `openai-compatible` covers most of them — DeepSeek, SiliconFlow, OpenRouter,
 * LM Studio, vLLM — by the base URL alone.
 */
export interface BaseUrlPreset {
  id: string
  label: string
  baseURL: string
  /** The model to suggest for this endpoint. Empty means "leave it to the user". */
  model: string
  /** Whether the endpoint needs an API key. */
  needsApiKey: boolean
}

export const BASE_URL_PRESETS: readonly BaseUrlPreset[] = [
  {
    id: "deepseek",
    label: "DeepSeek",
    baseURL: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    needsApiKey: true,
  },
  {
    id: "siliconflow",
    label: "SiliconFlow",
    baseURL: "https://api.siliconflow.cn/v1",
    model: "deepseek-ai/DeepSeek-V3",
    needsApiKey: true,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseURL: "https://openrouter.ai/api/v1",
    model: "deepseek/deepseek-chat",
    needsApiKey: true,
  },
  {
    id: "openai",
    label: "OpenAI",
    baseURL: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    needsApiKey: true,
  },
  {
    id: "ollama",
    label: "Ollama (local)",
    baseURL: "http://localhost:11434/v1",
    model: "gemma3:4b",
    needsApiKey: false,
  },
]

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
    logo: getLobeIconsCDNUrlFn("anthropic"),
    name: "Anthropic",
    website: "https://console.anthropic.com/settings/keys",
    apiKeyUrl: "https://console.anthropic.com/settings/keys",
  },
  google: {
    logo: getLobeIconsCDNUrlFn("gemini"),
    name: "Google Gemini",
    website: "https://aistudio.google.com/app/apikey",
    apiKeyUrl: "https://aistudio.google.com/app/apikey",
  },
  ollama: {
    logo: getLobeIconsCDNUrlFn("ollama"),
    name: "Ollama",
    website: "https://ollama.com",
  },
}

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
  ollama: {
    id: OLLAMA_PROVIDER_ID,
    name: PROVIDER_ITEMS.ollama.name,
    enabled: false,
    provider: "ollama",
    baseURL: "http://localhost:11434/v1",
    model: {
      ...DEFAULT_LLM_PROVIDER_MODELS.ollama,
      customModel: "gemma3:4b",
    },
  },
} as const satisfies Record<AllProviderTypes, ProviderConfig>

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
 * once their own key or daemon is there.
 */
export const DEFAULT_PROVIDER_CONFIG_LIST: ProvidersConfig = [
  DEFAULT_PROVIDER_CONFIG["openai-compatible"],
  { ...DEFAULT_PROVIDER_CONFIG.anthropic, enabled: false },
  { ...DEFAULT_PROVIDER_CONFIG.google, enabled: false },
  { ...DEFAULT_PROVIDER_CONFIG.ollama, enabled: false },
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
