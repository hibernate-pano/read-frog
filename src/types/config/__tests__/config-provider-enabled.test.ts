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

function withProviderEnabled(enabled: boolean) {
  return DEFAULT_CONFIG.providersConfig.map((provider) =>
    provider.id === PROVIDER_ID ? { ...provider, enabled } : provider,
  )
}

/**
 * The load-time schema answers one question: is this document shaped like the
 * config this build reads? Provider references are a runtime question — a
 * dangling id or an empty provider list is reported where the feature runs, and
 * never by treating the whole document as unreadable. See item 35 / ADR-005.
 */
describe("config schema shape validation", () => {
  it("accepts a per-feature id that names no provider", () => {
    for (const patch of [
      { pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: "does-not-exist" } },
      { videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, providerId: "does-not-exist" } },
      { inputTranslation: { ...DEFAULT_CONFIG.inputTranslation, providerId: "does-not-exist" } },
      {
        selectionToolbar: {
          ...DEFAULT_CONFIG.selectionToolbar,
          features: {
            ...DEFAULT_CONFIG.selectionToolbar.features,
            translate: {
              ...DEFAULT_CONFIG.selectionToolbar.features.translate,
              providerId: "does-not-exist",
            },
          },
        },
      },
    ]) {
      expect(getIssuePaths({ ...DEFAULT_CONFIG, ...patch })).toEqual([])
    }
  })

  it("accepts a feature pointing at a disabled provider", () => {
    expect(
      getIssuePaths({
        ...DEFAULT_CONFIG,
        providersConfig: withProviderEnabled(false),
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: PROVIDER_ID },
      }),
    ).toEqual([])
  })

  it("accepts an empty providers list as a legal user state", () => {
    expect(getIssuePaths({ ...DEFAULT_CONFIG, providersConfig: [] })).toEqual([])
  })

  it("accepts language detection set to llm without a provider", () => {
    // Resolution falls back to franc at runtime and logs why; the document is
    // still readable.
    expect(getIssuePaths({ ...DEFAULT_CONFIG, languageDetection: { mode: "llm" } })).toEqual([])
  })

  it("still rejects a section with the wrong shape", () => {
    expect(
      getIssuePaths({
        ...DEFAULT_CONFIG,
        contextMenu: { enabled: "sometimes" },
      }),
    ).toContain("contextMenu.enabled")
  })

  it("still rejects a missing section", () => {
    // `language` has no schema-level default, so its absence is a shape error.
    const { language: _language, ...withoutLanguage } = DEFAULT_CONFIG

    expect(getIssuePaths(withoutLanguage)).toContain("language")
  })

  it("still requires a non-empty provider id string", () => {
    expect(
      getIssuePaths({
        ...DEFAULT_CONFIG,
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: "" },
      }),
    ).toContain("pageTranslation.providerId")
  })
})
