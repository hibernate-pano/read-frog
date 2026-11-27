import type { ProviderConfig } from "@/types/config/provider"
import { describe, expect, it } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import {
  buildFeatureProviderPatch,
  resolveProviderConfig,
  resolveProviderConfigOrNull,
} from "@/utils/constants/feature-providers"
import {
  computeLanguageDetectionFallbackAfterDeletion,
  computeProviderFallbacksAfterDeletion,
  findFeatureMissingProvider,
  resolveLanguageDetectionConfigForModeChange,
} from "../helpers"

function getProviderById(id: string): ProviderConfig {
  const provider = DEFAULT_CONFIG.providersConfig.find((item) => item.id === id)
  if (!provider) throw new Error(`Provider "${id}" not found in DEFAULT_CONFIG.providersConfig`)
  return provider
}

const OPENAI = "openai-compatible-default"
const ANTHROPIC = "anthropic-default"
const GOOGLE = "google-default"

/** The default list with one more provider enabled, for cases that need two candidates. */
function twoEnabledProviders(): ProviderConfig[] {
  return [
    { ...getProviderById(OPENAI), enabled: false },
    { ...getProviderById(ANTHROPIC), enabled: true },
  ]
}

describe("feature providers", () => {
  describe("buildFeatureProviderPatch", () => {
    it("builds patch for a single feature assignment", () => {
      const patch = buildFeatureProviderPatch({
        pageTranslation: OPENAI,
      })

      expect(patch).toEqual({
        pageTranslation: {
          providerId: OPENAI,
        },
      })
    })

    it("builds patch for multiple feature assignments", () => {
      const patch = buildFeatureProviderPatch({
        pageTranslation: GOOGLE,
        selectionTranslation: OPENAI,
      })

      expect(patch).toEqual({
        pageTranslation: {
          providerId: GOOGLE,
        },
        selectionToolbar: {
          features: {
            translate: {
              providerId: OPENAI,
            },
          },
        },
      })
    })

    it("patches every feature this build has", () => {
      const patch = buildFeatureProviderPatch({
        pageTranslation: GOOGLE,
        videoSubtitles: GOOGLE,
        selectionTranslation: GOOGLE,
        inputTranslation: GOOGLE,
      })

      expect(patch).toEqual({
        pageTranslation: { providerId: GOOGLE },
        videoSubtitles: { providerId: GOOGLE },
        selectionToolbar: { features: { translate: { providerId: GOOGLE } } },
        inputTranslation: { providerId: GOOGLE },
      })
    })
  })

  describe("resolveProviderConfig", () => {
    it("uses the feature's stored id, whatever useOnlyMyKey says", () => {
      const config = {
        ...DEFAULT_CONFIG,
        providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) => ({
          ...provider,
          enabled: true,
        })),
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: ANTHROPIC },
      }

      for (const enabled of [true, false]) {
        expect(
          resolveProviderConfig({ ...config, useOnlyMyKey: { enabled } }, "pageTranslation").id,
        ).toBe(ANTHROPIC)
      }
    })

    it("returns null for a dangling id rather than another provider", () => {
      const config = {
        ...DEFAULT_CONFIG,
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: "gone" },
      }

      expect(resolveProviderConfigOrNull(config, "pageTranslation")).toBeNull()
      expect(() => resolveProviderConfig(config, "pageTranslation")).toThrow(/gone/)
    })

    it("returns null for a disabled provider rather than another enabled one", () => {
      const config = {
        ...DEFAULT_CONFIG,
        providersConfig: [
          { ...getProviderById(OPENAI), enabled: false },
          { ...getProviderById(ANTHROPIC), enabled: true },
        ],
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: OPENAI },
      }

      // The reference is kept and the document legal; resolution refuses it and
      // never borrows the enabled provider next to it.
      expect(resolveProviderConfigOrNull(config, "pageTranslation")).toBeNull()
      expect(() => resolveProviderConfig(config, "pageTranslation")).toThrow(new RegExp(OPENAI))
    })

    it("keeps resolving the configured provider while it is enabled", () => {
      const config = {
        ...DEFAULT_CONFIG,
        providersConfig: [{ ...getProviderById(OPENAI), enabled: true }],
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: OPENAI },
      }

      expect(resolveProviderConfig(config, "pageTranslation").id).toBe(OPENAI)
    })
  })

  describe("computeProviderFallbacksAfterDeletion", () => {
    it("returns fallback assignments for every affected feature when candidates exist", () => {
      const config = {
        ...DEFAULT_CONFIG,
        useOnlyMyKey: { enabled: false },
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: "deleted-provider" },
        videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, providerId: "deleted-provider" },
        selectionToolbar: {
          ...DEFAULT_CONFIG.selectionToolbar,
          features: {
            ...DEFAULT_CONFIG.selectionToolbar.features,
            translate: { enabled: true, providerId: "deleted-provider", shortcut: "Alt+T" },
          },
        },
        inputTranslation: { ...DEFAULT_CONFIG.inputTranslation, providerId: "deleted-provider" },
      }

      const fallbacks = computeProviderFallbacksAfterDeletion("deleted-provider", config, [
        { ...getProviderById(GOOGLE), enabled: true },
      ])

      expect(fallbacks).toEqual({
        pageTranslation: GOOGLE,
        videoSubtitles: GOOGLE,
        selectionTranslation: GOOGLE,
        inputTranslation: GOOGLE,
      })
    })

    it("leaves the features alone when the deleted provider is not the one they run on", () => {
      const config = {
        ...DEFAULT_CONFIG,
        useOnlyMyKey: { enabled: false },
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: OPENAI },
      }

      expect(
        computeProviderFallbacksAfterDeletion("deleted-provider", config, [
          getProviderById(OPENAI),
        ]),
      ).toEqual({})
    })

    it("assigns nothing when no remaining provider can run the feature", () => {
      const config = {
        ...DEFAULT_CONFIG,
        useOnlyMyKey: { enabled: false },
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: "deleted-provider" },
      }

      expect(computeProviderFallbacksAfterDeletion("deleted-provider", config, [])).toEqual({})
    })

    it("skips disabled providers", () => {
      const config = {
        ...DEFAULT_CONFIG,
        useOnlyMyKey: { enabled: false },
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: "deleted-provider" },
      }

      const fallbacks = computeProviderFallbacksAfterDeletion("deleted-provider", config, [
        { ...getProviderById(ANTHROPIC), enabled: false },
        { ...getProviderById(GOOGLE), enabled: true },
      ])

      expect(fallbacks.pageTranslation).toBe(GOOGLE)
    })
  })

  describe("findFeatureMissingProvider", () => {
    it("returns null while every feature keeps a provider that can run it", () => {
      expect(findFeatureMissingProvider(DEFAULT_CONFIG.providersConfig)).toBeNull()
    })

    it("reports the first feature left with nothing once the last provider goes", () => {
      expect(findFeatureMissingProvider([])).toBe("pageTranslation")
    })

    it("does not count a disabled provider as covering a feature", () => {
      expect(findFeatureMissingProvider([{ ...getProviderById(OPENAI), enabled: false }])).toBe(
        "pageTranslation",
      )
    })

    it("guards a feature the user has switched off, because its providerId is still stored", () => {
      // Letting a delete through would leave the slot pointing at a provider
      // that no longer exists, which resolves to null the moment the feature is
      // switched back on.
      expect(findFeatureMissingProvider(twoEnabledProviders(), DEFAULT_CONFIG)).toBeNull()
    })

    it("reports languageDetection when llm mode has no provider left", () => {
      const config = {
        ...DEFAULT_CONFIG,
        languageDetection: { mode: "llm" as const, providerId: OPENAI },
      }

      expect(findFeatureMissingProvider([], config)).toBe("pageTranslation")
    })

    it("leaves languageDetection out of it while it runs in basic mode", () => {
      const config = {
        ...DEFAULT_CONFIG,
        languageDetection: { mode: "basic" as const, providerId: OPENAI },
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, enabled: false },
        videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, enabled: false },
        inputTranslation: { ...DEFAULT_CONFIG.inputTranslation, enabled: false },
        selectionToolbar: {
          ...DEFAULT_CONFIG.selectionToolbar,
          features: {
            translate: { ...DEFAULT_CONFIG.selectionToolbar.features.translate, enabled: false },
          },
        },
      }

      // Every feature still stores a provider id, so all four are reported
      // before language detection is even considered.
      expect(findFeatureMissingProvider([], config)).toBe("pageTranslation")
    })
  })

  describe("resolveLanguageDetectionConfigForModeChange", () => {
    it("assigns the first enabled provider when switching from basic to llm", () => {
      const result = resolveLanguageDetectionConfigForModeChange(
        DEFAULT_CONFIG.languageDetection,
        "llm",
        DEFAULT_CONFIG.providersConfig,
      )

      expect(result).toEqual({ mode: "llm", providerId: OPENAI })
    })

    it("keeps the current provider when it is already enabled", () => {
      const result = resolveLanguageDetectionConfigForModeChange(
        { mode: "basic", providerId: ANTHROPIC },
        "llm",
        [{ ...getProviderById(ANTHROPIC), enabled: true }, getProviderById(OPENAI)],
      )

      expect(result).toEqual({ mode: "llm", providerId: ANTHROPIC })
    })

    it("returns null when no enabled provider is left, so the switch is refused", () => {
      const result = resolveLanguageDetectionConfigForModeChange(
        DEFAULT_CONFIG.languageDetection,
        "llm",
        DEFAULT_CONFIG.providersConfig.map((provider) => ({ ...provider, enabled: false })),
      )

      expect(result).toBeNull()
    })

    it("drops the provider id when switching back to basic", () => {
      expect(
        resolveLanguageDetectionConfigForModeChange(
          { mode: "llm", providerId: OPENAI },
          "basic",
          DEFAULT_CONFIG.providersConfig,
        ),
      ).toEqual({ mode: "basic" })
    })
  })

  describe("computeLanguageDetectionFallbackAfterDeletion", () => {
    it("reassigns language detection to the first enabled provider", () => {
      const config = {
        ...DEFAULT_CONFIG,
        languageDetection: { mode: "llm" as const, providerId: "deleted-provider" },
      }

      const result = computeLanguageDetectionFallbackAfterDeletion("deleted-provider", config, [
        { ...getProviderById(OPENAI), enabled: false },
        { ...getProviderById(GOOGLE), enabled: true },
      ])

      expect(result).toBe(GOOGLE)
    })

    it("changes nothing when detection runs on another provider", () => {
      const config = {
        ...DEFAULT_CONFIG,
        languageDetection: { mode: "llm" as const, providerId: OPENAI },
      }

      expect(
        computeLanguageDetectionFallbackAfterDeletion("deleted-provider", config, [
          getProviderById(OPENAI),
        ]),
      ).toBeNull()
    })

    it("changes nothing while detection runs in basic mode", () => {
      expect(
        computeLanguageDetectionFallbackAfterDeletion("deleted-provider", DEFAULT_CONFIG, [
          getProviderById(OPENAI),
        ]),
      ).toBeNull()
    })
  })
})
