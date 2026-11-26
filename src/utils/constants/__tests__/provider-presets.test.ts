import { describe, expect, it } from "vitest"
import { providerConfigItemSchema, providersConfigSchema } from "@/types/config/provider"
import { buildFreshDefaultConfig } from "@/utils/constants/config"
import {
  DEFAULT_PROVIDER_CONFIG_LIST,
  OPENAI_COMPATIBLE_PROVIDER_ID,
  PROVIDER_PRESETS,
  buildProviderConfigFromPreset,
  getProviderPreset,
} from "../providers"

/** ADR-005: a default target may never be loopback, whatever its `enabled` says. */
const LOOPBACK_HOSTNAME = /^(?:localhost|0\.0\.0\.0|\[::1\]|127(?:\.\d{1,3}){3})$/i

function isLoopbackTarget(baseURL: string | undefined): boolean {
  if (!baseURL) {
    return false
  }

  try {
    return LOOPBACK_HOSTNAME.test(new URL(baseURL).hostname)
  } catch {
    return false
  }
}

describe("fresh-install defaults (ADR-005)", () => {
  const fresh = buildFreshDefaultConfig()

  it("contains no loopback provider target, enabled or not", () => {
    expect(fresh.providersConfig.filter((provider) => isLoopbackTarget(provider.baseURL))).toEqual(
      [],
    )
  })

  it("contains no preset template entry", () => {
    const ids = fresh.providersConfig.map((provider) => provider.id)
    for (const preset of PROVIDER_PRESETS) {
      expect(ids).not.toContain(preset.id)
    }
    expect(ids).not.toContain("ollama-default")
    expect(fresh.providersConfig.some((provider) => provider.provider === "ollama")).toBe(false)
  })

  it("points every default provider reference at the enabled built-in provider", () => {
    expect(fresh.pageTranslation.providerId).toBe(OPENAI_COMPATIBLE_PROVIDER_ID)
    expect(fresh.videoSubtitles.providerId).toBe(OPENAI_COMPATIBLE_PROVIDER_ID)
    expect(fresh.inputTranslation.providerId).toBe(OPENAI_COMPATIBLE_PROVIDER_ID)
    expect(fresh.selectionToolbar.features.translate.providerId).toBe(OPENAI_COMPATIBLE_PROVIDER_ID)
  })

  it("keeps the exported default list in step with the fresh config", () => {
    expect(fresh.providersConfig).toEqual(DEFAULT_PROVIDER_CONFIG_LIST)
  })
})

describe("provider presets", () => {
  it("still enumerates the local Ollama template for the add-provider UI", () => {
    expect(getProviderPreset("ollama")).toMatchObject({
      provider: "ollama",
      baseURL: "http://localhost:11434/v1",
      needsApiKey: false,
    })
    expect(PROVIDER_PRESETS.map((preset) => preset.id)).toContain("ollama")
  })

  it("builds an addable provider from a loopback preset without touching defaults", () => {
    const preset = getProviderPreset("ollama")!
    const config = buildProviderConfigFromPreset(preset, buildFreshDefaultConfig().providersConfig)

    expect(providerConfigItemSchema.parse(config)).toEqual(config)
    expect(config.baseURL).toBe(preset.baseURL)
    expect(config.enabled).toBe(true)
    expect(
      buildFreshDefaultConfig().providersConfig.some((provider) => provider.id === config.id),
    ).toBe(false)
  })

  it("makes ids and names unique when a preset is added twice", () => {
    const preset = getProviderPreset("ollama")!
    const first = buildProviderConfigFromPreset(preset)
    const second = buildProviderConfigFromPreset(preset, [first])

    expect(second.id).not.toBe(first.id)
    expect(second.name).not.toBe(first.name)
    expect(providersConfigSchema.parse([first, second])).toHaveLength(2)
  })
})
