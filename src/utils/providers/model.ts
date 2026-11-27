import type { LLMProviderConfig } from "@/types/config/provider"
import { createAnthropic } from "@ai-sdk/anthropic"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { createOpenAICompatible } from "@ai-sdk/openai-compatible"
import { createOllama } from "ai-sdk-ollama"
import { getProviderHeadersWithOverride } from "./headers"
import { resolveModelId } from "./model-id"
import { ProviderSetupError } from "./provider-setup-error"

/**
 * Build a model from a config the caller already holds.
 *
 * Callers that were handed a provider config — a transported `providerRef`, say
 * — must use this rather than looking the id up again: re-reading storage picks
 * up edits made after the ref was captured, so the model would come from the
 * new row while the params derived from the ref came from the old one.
 */
export function getLanguageModelForConfig(providerConfig: LLMProviderConfig) {
  const headers = getProviderHeadersWithOverride(providerConfig.provider, providerConfig.headers)
  const modelId = resolveModelId(providerConfig.model)
  if (!modelId) {
    throw new ProviderSetupError("Model is undefined")
  }

  const shared = {
    ...(providerConfig.apiKey && { apiKey: providerConfig.apiKey }),
    ...(headers && { headers }),
  }
  const baseURL = providerConfig.baseURL

  switch (providerConfig.provider) {
    case "openai-compatible":
      return createOpenAICompatible({
        name: providerConfig.provider,
        baseURL: providerConfig.baseURL,
        supportsStructuredOutputs: true,
        ...shared,
      }).languageModel(modelId)
    case "anthropic":
      return createAnthropic({ ...(baseURL && { baseURL }), ...shared }).languageModel(modelId)
    case "google":
      return createGoogleGenerativeAI({ ...(baseURL && { baseURL }), ...shared }).languageModel(
        modelId,
      )
    case "ollama":
      return createOllama({ ...(baseURL && { baseURL }), ...shared }).languageModel(modelId, {
        think: false,
      })
    default:
      throw new ProviderSetupError("Unsupported provider")
  }
}
