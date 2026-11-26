import { describe, expect, it } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import {
  DEFAULT_PROVIDER_CONFIG,
  buildProviderConfigFromPreset,
  getProviderPreset,
} from "@/utils/constants/providers"
import { getSubtitlesPassLimits } from "../translator"

const AI_LIMITS = { maxItemsPerBatch: 1, maxCharactersPerBatch: 200 }

function configWithProvider(providerId: string, providersConfig = DEFAULT_CONFIG.providersConfig) {
  return {
    ...DEFAULT_CONFIG,
    providersConfig,
    videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, providerId, batchQueueConfig: AI_LIMITS },
  }
}

describe("subtitles pass limits", () => {
  it("uses the reader's batch limits for their provider", () => {
    const provider = DEFAULT_PROVIDER_CONFIG["openai-compatible"]
    expect(getSubtitlesPassLimits(configWithProvider(provider.id, [provider]))).toEqual(AI_LIMITS)
  })

  it("uses the same limits whichever provider is selected", () => {
    // Every provider in this build is an LLM taking a whole group in one
    // request; there is no per-cue service left with a group size of its own.
    const providerIds = [
      DEFAULT_PROVIDER_CONFIG["openai-compatible"].id,
      DEFAULT_PROVIDER_CONFIG.anthropic.id,
      DEFAULT_PROVIDER_CONFIG.google.id,
      // Ollama is a preset, not a default: build it the way the settings page does.
      buildProviderConfigFromPreset(getProviderPreset("ollama")!).id,
    ]

    for (const providerId of providerIds) {
      expect(getSubtitlesPassLimits(configWithProvider(providerId))).toEqual(AI_LIMITS)
    }
  })

  it("returns the configured limits as they are, including a one-cue group", () => {
    expect(getSubtitlesPassLimits(DEFAULT_CONFIG)).toEqual(
      DEFAULT_CONFIG.videoSubtitles.batchQueueConfig,
    )
  })
})
