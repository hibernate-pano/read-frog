import type { PartialDeep } from "type-fest"
import type { ProviderConfig } from "@/types/config/provider"
import { createStore } from "jotai"
import { describe, expect, it } from "vitest"
import { configAtom } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { FEATURE_PROVIDER_DEFS } from "@/utils/constants/feature-providers"
import { DEFAULT_PROVIDER_CONFIG } from "@/utils/constants/providers"
import { featureProviderRefAtom, updateLLMProviderConfig, updateProviderConfig } from "../provider"

describe("provider config updates", () => {
  it("merges nested LLM model updates without changing untouched fields", () => {
    const result = updateLLMProviderConfig(DEFAULT_PROVIDER_CONFIG.anthropic, {
      model: {
        customModel: "claude-sonnet-5-5",
        isCustomModel: true,
      },
    })

    expect(result.model).toEqual({
      ...DEFAULT_PROVIDER_CONFIG.anthropic.model,
      customModel: "claude-sonnet-5-5",
      isCustomModel: true,
    })
    expect(result.provider).toBe("anthropic")
  })

  it("merges provider option objects and preserves the rest of the config", () => {
    const result = updateProviderConfig(DEFAULT_PROVIDER_CONFIG.anthropic, {
      providerOptions: {
        reasoningEffort: "minimal",
      },
    })

    expect(result.providerOptions).toEqual({ reasoningEffort: "minimal" })
    expect(result.model).toEqual(DEFAULT_PROVIDER_CONFIG.anthropic.model)
    expect(result.provider).toBe("anthropic")
  })

  it("merges provider headers and preserves the rest of the config", () => {
    const result = updateProviderConfig(DEFAULT_PROVIDER_CONFIG.anthropic, {
      headers: {
        "X-Test": "1",
      },
    })

    expect(result.headers).toEqual({ "X-Test": "1" })
    expect(result.model).toEqual(DEFAULT_PROVIDER_CONFIG.anthropic.model)
    expect(result.provider).toBe("anthropic")
  })

  it("merges a base URL into the OpenAI-compatible provider", () => {
    const result = updateProviderConfig(DEFAULT_PROVIDER_CONFIG["openai-compatible"], {
      baseURL: "https://api.openai.com/v1",
    })

    expect(result.baseURL).toBe("https://api.openai.com/v1")
    expect(result.provider).toBe("openai-compatible")
  })

  it("rejects merged configs that no longer match the provider schema", () => {
    const invalidUpdates = {
      provider: "openai",
    } as unknown as PartialDeep<ProviderConfig>

    expect(() =>
      updateProviderConfig(DEFAULT_PROVIDER_CONFIG["openai-compatible"], invalidUpdates),
    ).toThrow(/Invalid/)
  })
})

describe("feature provider refs", () => {
  it("resolves the stored provider as a local ref", () => {
    const store = createStore()

    expect(store.get(featureProviderRefAtom("pageTranslation"))).toMatchObject({
      kind: "local",
      id: DEFAULT_CONFIG.pageTranslation.providerId,
    })
  })

  it("resolves to null once the stored provider is gone", () => {
    const store = createStore()
    const config = structuredClone(DEFAULT_CONFIG)
    config.providersConfig = config.providersConfig.filter(
      (provider) => provider.id !== config.pageTranslation.providerId,
    )
    store.set(configAtom, config)

    expect(store.get(featureProviderRefAtom("pageTranslation"))).toBeNull()
  })

  it.each(["selectionTranslation", "inputTranslation"] as const)(
    "resolves to null for a disabled %s provider, even when another is enabled",
    (featureKey) => {
      const store = createStore()
      const config = structuredClone(DEFAULT_CONFIG)
      const configuredId = FEATURE_PROVIDER_DEFS[featureKey].getProviderId(config)
      config.providersConfig = config.providersConfig.map((provider) =>
        provider.id === configuredId
          ? { ...provider, enabled: false }
          : { ...provider, enabled: true },
      )
      store.set(configAtom, config)

      expect(store.get(featureProviderRefAtom(featureKey))).toBeNull()
    },
  )
})
