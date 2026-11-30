import type { Config } from "@/types/config/config"
import type { LLMProviderConfig } from "@/types/config/provider"
import { describe, expect, it } from "vitest"
import { configSchema } from "@/types/config/config"
import { findFeatureMissingProvider } from "@/utils/config/helpers"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { applyProviderDeletion, planProviderDeletion } from "../provider-deletion"

const SHARED: LLMProviderConfig = {
  id: "shared",
  name: "Shared",
  enabled: true,
  provider: "openai-compatible",
  baseURL: "https://shared.example/v1",
  model: { model: "use-custom-model", isCustomModel: true, customModel: "shared-model" },
}

function configWith(overrides: Partial<Config> = {}): Config {
  return { ...structuredClone(DEFAULT_CONFIG), ...overrides }
}

function withShared(): Config {
  const config = configWith()
  return { ...config, providersConfig: [...config.providersConfig, SHARED] }
}

/** Every feature and language detection run on `providerId`. */
function boundTo(config: Config, providerId: string): Config {
  return {
    ...config,
    pageTranslation: { ...config.pageTranslation, providerId },
    videoSubtitles: { ...config.videoSubtitles, providerId },
    inputTranslation: { ...config.inputTranslation, providerId },
    selectionToolbar: {
      ...config.selectionToolbar,
      features: {
        ...config.selectionToolbar.features,
        translate: { ...config.selectionToolbar.features.translate, providerId },
      },
    },
  }
}

describe("planProviderDeletion", () => {
  it("moves every feature that used the provider to one that can still run it", () => {
    const config = boundTo(withShared(), SHARED.id)

    const plan = planProviderDeletion(SHARED.id, config)

    expect(plan.blockedBy).toBeNull()
    expect(plan.featureRebinds).toEqual({
      pageTranslation: "openai-compatible-default",
      videoSubtitles: "openai-compatible-default",
      selectionTranslation: "openai-compatible-default",
      inputTranslation: "openai-compatible-default",
    })
    expect(plan.languageDetectionRebind).toBeNull()
  })

  it("refuses when the features would be left with no provider that can run them", () => {
    // The only enabled provider is the one being deleted; the rest are switched off,
    // and a switched-off provider is never a fallback (`requireEnable: true`).
    const config = boundTo(
      configWith({
        providersConfig: [SHARED, { ...DEFAULT_CONFIG.providersConfig[1]!, enabled: false }],
      }),
      SHARED.id,
    )

    const plan = planProviderDeletion(SHARED.id, config)

    expect(plan.blockedBy).toBe("pageTranslation")
    expect(plan.featureRebinds).toEqual({})
  })

  it("cannot be blocked by language detection alone in this build", () => {
    // The config-aware call also checks LLM language detection, but every translate
    // provider here IS an LLM: a remaining list with no enabled LLM (the only way
    // that check can fail) already blocks the four features first. The check stays
    // in place for a build that grows a non-LLM translate provider.
    const noEnabledLlm = DEFAULT_CONFIG.providersConfig.map((provider) => ({
      ...provider,
      enabled: false,
    }))
    const config = configWith({ languageDetection: { mode: "llm", providerId: "gone" } })

    expect(findFeatureMissingProvider(noEnabledLlm)).toBe("pageTranslation")
    expect(findFeatureMissingProvider(noEnabledLlm, config)).toBe("pageTranslation")
  })

  it("moves language detection when it used the deleted provider", () => {
    const config = withShared()
    const detection = { ...config.languageDetection, mode: "llm" as const, providerId: SHARED.id }

    const plan = planProviderDeletion(SHARED.id, { ...config, languageDetection: detection })

    expect(plan.blockedBy).toBeNull()
    expect(plan.languageDetectionRebind).toBe("openai-compatible-default")
  })
})

describe("applyProviderDeletion", () => {
  it("removes the row and rebinds in the same patch, leaving a config that still parses", () => {
    const config = boundTo(withShared(), SHARED.id)

    const patch = applyProviderDeletion(config, SHARED.id)
    const next = { ...config, ...patch }

    expect(next.providersConfig.map((provider) => provider.id)).toEqual([
      "openai-compatible-default",
      "anthropic-default",
      "google-default",
    ])
    expect(next.pageTranslation.providerId).toBe("openai-compatible-default")
    expect(next.videoSubtitles.providerId).toBe("openai-compatible-default")
    expect(next.inputTranslation.providerId).toBe("openai-compatible-default")
    expect(next.selectionToolbar.features.translate.providerId).toBe("openai-compatible-default")
    expect(configSchema.safeParse(next).success).toBe(true)
  })

  it("changes nothing when the plan refuses the deletion", () => {
    const config = boundTo(
      configWith({
        providersConfig: [SHARED, { ...DEFAULT_CONFIG.providersConfig[1]!, enabled: false }],
      }),
      SHARED.id,
    )

    expect(applyProviderDeletion(config, SHARED.id)).toEqual({})
    expect(config.providersConfig).toHaveLength(2)
  })
})
