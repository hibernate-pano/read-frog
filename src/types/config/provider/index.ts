import type { AllProviderTypes, LLMProviderTypes, TranslateProviderTypes } from "./constants"
import type {
  APIProviderConfig,
  CustomModelOnlyProviderConfig,
  DedicatedLLMProviderConfig,
  LLMProviderConfig,
  OpenAICompatibleLLMProviderConfig,
  ProtocolCompatibleLLMProviderConfig,
  PureAPIProviderConfig,
  TranslateProviderConfig,
} from "./schemas"

export * from "./constants"
export * from "./schemas"

/** Every provider in this build is an LLM provider. */
export function isTranslateProvider(provider: string): provider is TranslateProviderTypes {
  return isLLMProviderType(provider)
}

export function isLLMProvider(provider: string): provider is LLMProviderTypes {
  return isLLMProviderType(provider)
}

export function isLLMProviderType(provider: string): provider is AllProviderTypes {
  return (ALL_PROVIDER_TYPE_SET as ReadonlySet<string>).has(provider)
}

const ALL_PROVIDER_TYPE_SET = new Set<string>([
  "openai-compatible",
  "anthropic",
  "google",
  "ollama",
])

export function isOpenAICompatibleLLMProviderConfig(
  config: unknown,
): config is OpenAICompatibleLLMProviderConfig {
  return (config as { provider?: string } | null)?.provider === "openai-compatible"
}

export function isProtocolCompatibleLLMProviderConfig(
  config: unknown,
): config is ProtocolCompatibleLLMProviderConfig {
  return (config as { provider?: string } | null)?.provider === "openai-compatible"
}

export function isDedicatedLLMProviderConfig(
  config: unknown,
): config is DedicatedLLMProviderConfig {
  const provider = (config as { provider?: string } | null)?.provider
  return provider === "anthropic" || provider === "google" || provider === "ollama"
}

export function isAPIProviderConfig(config: unknown): config is APIProviderConfig {
  return isLLMProviderType((config as { provider?: string } | null)?.provider ?? "")
}

export function isPureAPIProviderConfig(config: unknown): config is PureAPIProviderConfig {
  return isAPIProviderConfig(config)
}

export function isCustomModelOnlyProviderConfig(
  config: unknown,
): config is CustomModelOnlyProviderConfig {
  return isAPIProviderConfig(config)
}

export function isLLMProviderConfig(config: unknown): config is LLMProviderConfig {
  return isLLMProviderType((config as { provider?: string } | null)?.provider ?? "")
}

/** Every provider in this build can translate: there is no non-LLM provider left. */
export function isTranslateProviderConfig(config: unknown): config is TranslateProviderConfig {
  return isLLMProviderConfig(config)
}
