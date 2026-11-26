import { describe, expect, it } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { DEFAULT_PROVIDER_CONFIG } from "@/utils/constants/providers"
import { configSchema } from "../config"

function getIssuePaths(input: unknown) {
  const result = configSchema.safeParse(input)
  if (result.success) {
    return []
  }

  return result.error.issues.map((issue) => issue.path.join("."))
}

const PROVIDER_ID = DEFAULT_PROVIDER_CONFIG["openai-compatible"].id
const ONLY_MY_KEY_OFF = { enabled: false }

function withProviderEnabled(enabled: boolean) {
  return DEFAULT_CONFIG.providersConfig.map((provider) =>
    provider.id === PROVIDER_ID ? { ...provider, enabled } : provider,
  )
}

describe("config provider validation", () => {
  // With "只用我的 Key" on — the default — every feature runs on the user's own
  // primary provider, so a stale per-feature id is inert. Treating it as fatal
  // would wipe the settings of anyone upgrading from a build that had more
  // provider kinds than this one.
  it("ignores a stale per-feature id while every feature runs on the user's own key", () => {
    expect(
      getIssuePaths({
        ...DEFAULT_CONFIG,
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: "does-not-exist" },
      }),
    ).not.toContain("pageTranslation.providerId")
  })

  it("rejects a feature naming a disabled provider once it picks its own", () => {
    expect(
      getIssuePaths({
        ...DEFAULT_CONFIG,
        useOnlyMyKey: ONLY_MY_KEY_OFF,
        providersConfig: withProviderEnabled(false),
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: PROVIDER_ID },
      }),
    ).toContain("pageTranslation.providerId")

    expect(
      getIssuePaths({
        ...DEFAULT_CONFIG,
        useOnlyMyKey: ONLY_MY_KEY_OFF,
        providersConfig: withProviderEnabled(false),
        selectionToolbar: {
          ...DEFAULT_CONFIG.selectionToolbar,
          features: {
            ...DEFAULT_CONFIG.selectionToolbar.features,
            translate: {
              ...DEFAULT_CONFIG.selectionToolbar.features.translate,
              providerId: PROVIDER_ID,
            },
          },
        },
      }),
    ).toContain("selectionToolbar.features.translate.providerId")
  })

  it("accepts every enabled provider wherever the capability is needed", () => {
    // Every provider this build ships can translate and can be prompted, so one
    // id serves every feature; the capability gate is what keeps this honest.
    for (const provider of DEFAULT_CONFIG.providersConfig.filter((p) => p.enabled)) {
      const providerId = provider.id
      for (const patch of [
        { pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId } },
        { videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, providerId } },
        { inputTranslation: { ...DEFAULT_CONFIG.inputTranslation, providerId } },
        {
          selectionToolbar: {
            ...DEFAULT_CONFIG.selectionToolbar,
            features: {
              ...DEFAULT_CONFIG.selectionToolbar.features,
              translate: {
                ...DEFAULT_CONFIG.selectionToolbar.features.translate,
                providerId,
              },
            },
          },
        },
        { languageDetection: { mode: "llm" as const, providerId } },
      ]) {
        expect(
          getIssuePaths({ ...DEFAULT_CONFIG, useOnlyMyKey: ONLY_MY_KEY_OFF, ...patch }),
        ).toEqual([])
      }
    }
  })

  it("rejects a provider id the config does not have", () => {
    expect(
      getIssuePaths({
        ...DEFAULT_CONFIG,
        useOnlyMyKey: ONLY_MY_KEY_OFF,
        inputTranslation: { ...DEFAULT_CONFIG.inputTranslation, providerId: "does-not-exist" },
      }),
    ).toContain("inputTranslation.providerId")
  })

  it("requires a provider once language detection runs on one", () => {
    expect(
      getIssuePaths({
        ...DEFAULT_CONFIG,
        languageDetection: { mode: "llm" as const },
      }),
    ).toContain("languageDetection.providerId")

    expect(
      getIssuePaths({
        ...DEFAULT_CONFIG,
        languageDetection: { mode: "llm" as const, providerId: "does-not-exist" },
      }),
    ).toContain("languageDetection.providerId")
  })
})
