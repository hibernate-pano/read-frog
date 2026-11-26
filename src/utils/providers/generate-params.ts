import type { JSONValue } from "ai"
import type { LLMProviderConfig } from "@/types/config/provider"
import { resolveModelId } from "@/utils/providers/model-id"
import { getProviderOptionsWithOverride } from "@/utils/providers/options"

export interface LocalGenerateTextParams {
  temperature: number | undefined
  providerOptions: Record<string, Record<string, JSONValue>> | undefined
}

/**
 * The per-provider knobs every non-streaming local call passes to the AI SDK.
 * Extracted because the exact `resolveModelId` + `getProviderOptionsWithOverride`
 * pair was copy-pasted verbatim in the article summary, subtitle segmentation,
 * and language detection paths, and routing all three through one helper needs
 * a single source for it.
 */
export function buildLocalGenerateTextParams(config: LLMProviderConfig): LocalGenerateTextParams {
  const modelName = resolveModelId(config.model)

  return {
    temperature: config.temperature,
    providerOptions: getProviderOptionsWithOverride(
      modelName ?? "",
      config.provider,
      config.providerOptions,
    ),
  }
}
