import { LLM_PROVIDER_MODELS } from "@/utils/constants/models"

// Re-export for external consumers.
export { LLM_PROVIDER_MODELS }

/* ──────────────────────────────
  Provider type unions
  ────────────────────────────── */

/**
 * The provider kinds this build talks to.
 *
 * `openai-compatible` covers most endpoints (DeepSeek, Kimi, Qwen, Groq,
 * SiliconFlow, LM Studio, vLLM and Ollama's own OpenAI-compatible surface);
 * `anthropic` and `google` are there for the people whose key is a Claude or a
 * Gemini one; `ollama` is the local daemon.
 */
export const LLM_PROVIDER_TYPES = ["openai-compatible", "anthropic", "google", "ollama"] as const

export type LLMProviderTypes = (typeof LLM_PROVIDER_TYPES)[number]

/** Every provider this build has is an LLM: there is no machine-translation endpoint left. */
export const TranslateProviderTypes = LLM_PROVIDER_TYPES
export type TranslateProviderTypes = LLMProviderTypes

export const AllProviderTypes = LLM_PROVIDER_TYPES
export type AllProviderTypes = LLMProviderTypes

export const APIProviderTypes = LLM_PROVIDER_TYPES
export type APIProviderTypes = LLMProviderTypes

export const PureAPIProviderTypes = LLM_PROVIDER_TYPES
export type PureAPIProviderTypes = LLMProviderTypes

/** Providers addressed by an OpenAI-compatible base URL. */
export const OpenAICompatibleLLMProviderTypes = ["openai-compatible"] as const
export type OpenAICompatibleLLMProviderTypes = (typeof OpenAICompatibleLLMProviderTypes)[number]

/** Providers addressed by a protocol-compatible base URL (OpenAI-compatible today). */
export const ProtocolCompatibleLLMProviderTypes = OpenAICompatibleLLMProviderTypes
export type ProtocolCompatibleLLMProviderTypes = OpenAICompatibleLLMProviderTypes

/** Providers with an endpoint of their own rather than a base URL the user types. */
export const DedicatedLLMProviderTypes = ["anthropic", "google", "ollama"] as const
export type DedicatedLLMProviderTypes = (typeof DedicatedLLMProviderTypes)[number]

/** Providers whose model is always one the user names. */
export const CustomModelOnlyProviderTypes = LLM_PROVIDER_TYPES
export type CustomModelOnlyProviderTypes = LLMProviderTypes

/** Reasoning knobs the AI SDK exposes for the models that take them. */
export const AI_SDK_REASONING_VALUES = ["low", "medium", "high"] as const
export type AISDKReasoning = (typeof AI_SDK_REASONING_VALUES)[number]
