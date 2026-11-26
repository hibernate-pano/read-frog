import { describe, expect, it } from "vitest"
import { configSchema } from "@/types/config/config"
import { buildFreshDefaultConfig, DEFAULT_CONFIG } from "@/utils/constants/config"
import { OPENAI_COMPATIBLE_PROVIDER_ID } from "@/utils/constants/providers"

describe("DEFAULT_CONFIG", () => {
  // G2.6. The schema's top-level `.superRefine` checks that every feature's
  // provider id names a provider that exists, is enabled and can translate.
  // A default that fails it would be replaced by the very same object on every
  // start (see `utils/config/init.ts`), wiping the user's base URL and key.
  it("parses against the config schema", () => {
    const result = configSchema.safeParse(DEFAULT_CONFIG)
    if (!result.success) {
      console.error(result.error.issues)
    }

    expect(result.success).toBe(true)
  })

  it("points every feature at the provider a fresh install ships enabled", () => {
    expect([
      DEFAULT_CONFIG.pageTranslation.providerId,
      DEFAULT_CONFIG.selectionToolbar.features.translate.providerId,
      DEFAULT_CONFIG.inputTranslation.providerId,
      DEFAULT_CONFIG.videoSubtitles.providerId,
    ]).toEqual(Array.from({ length: 4 }, () => OPENAI_COMPATIBLE_PROVIDER_ID))

    expect(
      DEFAULT_CONFIG.providersConfig.find(
        (provider) => provider.id === OPENAI_COMPATIBLE_PROVIDER_ID,
      ),
    ).toEqual(expect.objectContaining({ enabled: true, provider: "openai-compatible" }))
  })

  it("ships the three provider kinds a fresh install can use without a local daemon", () => {
    // Ollama is a preset, not a default: its loopback endpoint may only enter
    // the config when the user adds it (ADR-005). See provider-presets.test.ts.
    expect(DEFAULT_CONFIG.providersConfig.map((provider) => provider.provider)).toEqual([
      "openai-compatible",
      "anthropic",
      "google",
    ])
    // Only the OpenAI-compatible one starts enabled: the others need their own
    // key before they can answer.
    expect(
      DEFAULT_CONFIG.providersConfig.filter((provider) => provider.enabled).map((p) => p.provider),
    ).toEqual(["openai-compatible"])
  })

  it("switches 只用我的 Key on, because there is no other provider to offer", () => {
    expect(DEFAULT_CONFIG.useOnlyMyKey).toEqual({ enabled: true })
  })
})

describe("buildFreshDefaultConfig", () => {
  // G2.6, the same assertion on the object a fresh install actually writes.
  it("parses against the config schema", () => {
    const result = configSchema.safeParse(buildFreshDefaultConfig())
    if (!result.success) {
      console.error(result.error.issues)
    }

    expect(result.success).toBe(true)
  })

  it("hands out its own provider objects, not the shared defaults", () => {
    const config = buildFreshDefaultConfig()
    const provider = config.providersConfig.find(
      (candidate) => candidate.id === OPENAI_COMPATIBLE_PROVIDER_ID,
    )!
    const shared = DEFAULT_CONFIG.providersConfig.find(
      (candidate) => candidate.id === OPENAI_COMPATIBLE_PROVIDER_ID,
    )!

    expect(provider).not.toBe(shared)
    expect(provider).toEqual(shared)
  })
})
