import { describe, expect, it } from "vitest"
import {
  DedicatedLLMProviderTypes,
  LLM_PROVIDER_TYPES,
  OpenAICompatibleLLMProviderTypes,
  apiProviderConfigItemSchema,
  providersConfigSchema,
} from "@/types/config/provider"
import {
  DEFAULT_PROVIDER_CONFIG,
  DEFAULT_PROVIDER_CONFIG_LIST,
  PROVIDER_GROUPS,
  PROVIDER_ITEMS,
  PROVIDER_PRESETS,
  PROVIDER_URL_PLACEHOLDERS,
  buildProviderConfigFromPreset,
} from "../providers"

describe("provider constants", () => {
  it("keeps every built-in default provider compatible with its model schema", () => {
    for (const provider of Object.values(DEFAULT_PROVIDER_CONFIG)) {
      expect(apiProviderConfigItemSchema.parse(provider)).toEqual(provider)
    }
  })

  it("uses the custom provider SVG shape for the compatible provider", () => {
    expect(PROVIDER_ITEMS["openai-compatible"].logo("light")).toContain("custom-provider.svg")
    expect(PROVIDER_ITEMS["openai-compatible"].logo("dark")).toContain("custom-provider.svg")
  })

  // A provider row is drawn on a fresh install, before anything is configured.
  // A CDN URL here would be an outbound request the user never asked for.
  it("serves every provider logo from the extension bundle, never the network", () => {
    for (const type of LLM_PROVIDER_TYPES) {
      for (const theme of ["light", "dark"] as const) {
        const logo = PROVIDER_ITEMS[type].logo(theme)
        expect(logo).not.toMatch(/^(?:https?:)?\/\//i)
        expect(logo).toContain(".svg")
      }
    }
  })

  it("ships a black and a white fill for every branded logo", () => {
    for (const type of DedicatedLLMProviderTypes) {
      expect(PROVIDER_ITEMS[type].logo("light")).toContain(`${type}-light.svg`)
      expect(PROVIDER_ITEMS[type].logo("dark")).toContain(`${type}-dark.svg`)
    }
  })

  it("defines provider-specific URL placeholders", () => {
    expect(PROVIDER_URL_PLACEHOLDERS["openai-compatible"]).toBe("https://api.deepseek.com/v1")
    expect(PROVIDER_URL_PLACEHOLDERS.anthropic).toBe("https://api.anthropic.com/v1")
    expect(PROVIDER_URL_PLACEHOLDERS.google).toBe(
      "https://generativelanguage.googleapis.com/v1beta",
    )
    expect(PROVIDER_URL_PLACEHOLDERS.ollama).toBe("http://localhost:11434/v1")
  })

  it("defines disjoint and exhaustive provider taxonomies", () => {
    expect(OpenAICompatibleLLMProviderTypes).toEqual(["openai-compatible"])
    expect(DedicatedLLMProviderTypes).toEqual(["anthropic", "google", "ollama"])

    const openAICompatibleTypes = new Set<string>(OpenAICompatibleLLMProviderTypes)
    const dedicatedTypes = new Set<string>(DedicatedLLMProviderTypes)

    expect([...openAICompatibleTypes].filter((type) => dedicatedTypes.has(type))).toEqual([])
    expect([...openAICompatibleTypes, ...dedicatedTypes].sort()).toEqual(
      [...LLM_PROVIDER_TYPES].sort(),
    )
  })

  it("keeps existing OpenAI-compatible ids and saved names unchanged", () => {
    const existingConfig = {
      ...DEFAULT_PROVIDER_CONFIG["openai-compatible"],
      id: "openai-compatible-default",
      name: "Custom Provider",
    }

    expect(providersConfigSchema.parse([existingConfig])).toEqual([existingConfig])
  })

  it("groups the compatible provider under the compatible providers key", () => {
    expect(PROVIDER_GROUPS.compatibleProviders.types).toEqual(OpenAICompatibleLLMProviderTypes)
    expect(PROVIDER_GROUPS).not.toHaveProperty("openaiCompatibleProviders")
  })

  // A fresh install offers one provider to fill in and three that are there to
  // be filled in later. Two enabled providers would mean the reader's key is
  // not the one that runs.
  it("ships exactly one enabled provider in the default list", () => {
    expect(DEFAULT_PROVIDER_CONFIG_LIST.filter((provider) => provider.enabled)).toHaveLength(1)
    expect(DEFAULT_PROVIDER_CONFIG_LIST.filter((provider) => provider.enabled)[0]?.id).toBe(
      DEFAULT_PROVIDER_CONFIG["openai-compatible"].id,
    )
  })

  it("gives every built-in provider an id, a name and a custom model id", () => {
    for (const config of Object.values(DEFAULT_PROVIDER_CONFIG)) {
      expect(config.id).toBeTruthy()
      expect(config.name).toBeTruthy()
      expect(config.model.isCustomModel).toBe(true)
      expect(config.model.customModel).toBeTruthy()
    }
  })

  it("builds every preset into a provider the schema accepts", () => {
    for (const preset of PROVIDER_PRESETS) {
      const config = buildProviderConfigFromPreset(preset)
      expect(apiProviderConfigItemSchema.parse(config)).toEqual(config)
      expect(config.id).toBe(preset.id)
      expect(config.name).toBe(preset.label)
      expect(config.enabled).toBe(true)
      expect(config.baseURL).toBe(preset.baseURL)
      expect(config.model.isCustomModel).toBe(true)
      expect(config.model.customModel).toBe(preset.model)
    }
  })
})
