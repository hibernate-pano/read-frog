import type { PromptableProviderRef } from "@/utils/providers/provider-ref"

export interface BackgroundGenerateTextPayload {
  providerRef: PromptableProviderRef
  instructions: string
  prompt: string
  maxRetries?: number
}

export interface BackgroundGenerateTextResponse {
  text: string
}
