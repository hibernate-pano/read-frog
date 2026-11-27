import { describe, expect, it } from "vitest"
import { configSchema, CONFIG_SECTION_KEYS } from "@/types/config/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { recoverConfig } from "../recovery"

const apiKeyFixture = "fixture-value"

function storedWithApiKey() {
  return {
    ...structuredClone(DEFAULT_CONFIG),
    providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) =>
      provider.id === "openai-compatible-default"
        ? { ...provider, apiKey: apiKeyFixture }
        : provider,
    ),
  }
}

describe("recoverConfig", () => {
  it("returns a valid stored config unchanged", () => {
    const stored = storedWithApiKey()
    const { config, resetSections, droppedProviderRows } = recoverConfig(stored)

    expect(resetSections).toEqual([])
    expect(droppedProviderRows).toBe(0)
    expect(config).toEqual(stored)
  })

  it("resets only the section that cannot be read", () => {
    const stored = {
      ...storedWithApiKey(),
      language: { ...DEFAULT_CONFIG.language, targetCode: "ja" },
      contextMenu: { enabled: "sometimes" },
    }

    const { config, resetSections } = recoverConfig(stored)

    expect(resetSections).toEqual(["contextMenu"])
    expect(config.contextMenu).toEqual(DEFAULT_CONFIG.contextMenu)
    // Everything else is the reader's, not the defaults.
    expect(config.language.targetCode).toBe("ja")
    expect(
      config.providersConfig.find((provider) => provider.id === "openai-compatible-default"),
    ).toEqual(expect.objectContaining({ apiKey: apiKeyFixture }))
  })

  it("keeps every readable provider row when one row is malformed", () => {
    const good = {
      ...DEFAULT_CONFIG.providersConfig[0]!,
      apiKey: apiKeyFixture,
    }
    const stored = {
      ...structuredClone(DEFAULT_CONFIG),
      providersConfig: [good, { id: "broken-row" }],
    }

    const { config, resetSections, droppedProviderRows } = recoverConfig(stored)

    expect(resetSections).toEqual([])
    expect(droppedProviderRows).toBe(1)
    expect(config.providersConfig).toEqual([good])
  })

  it("keeps the first of two rows that repeat an id or a name and counts both drops", () => {
    const first = {
      ...DEFAULT_CONFIG.providersConfig[0]!,
      apiKey: apiKeyFixture,
    }
    const stored = {
      ...structuredClone(DEFAULT_CONFIG),
      providersConfig: [
        first,
        { ...first, name: "repeated-id" },
        { ...first, id: "repeated-name" },
      ],
    }

    const { config, resetSections, droppedProviderRows } = recoverConfig(stored)

    // Duplicate rows are dropped one by one; the providers section is not reset.
    expect(resetSections).toEqual([])
    expect(droppedProviderRows).toBe(2)
    expect(config.providersConfig).toEqual([first])
  })

  it("keeps an empty provider list as the reader left it", () => {
    const stored = { ...structuredClone(DEFAULT_CONFIG), providersConfig: [] }
    const { config, resetSections } = recoverConfig(stored)

    expect(resetSections).toEqual([])
    expect(config.providersConfig).toEqual([])
    expect(configSchema.safeParse(config).success).toBe(true)
  })

  it("leaves a dangling per-feature provider id alone", () => {
    const stored = {
      ...structuredClone(DEFAULT_CONFIG),
      pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: "provider-that-is-gone" },
    }

    const { config, resetSections } = recoverConfig(stored)

    expect(resetSections).toEqual([])
    // No silent switch to another provider: resolution reports it where it runs.
    expect(config.pageTranslation.providerId).toBe("provider-that-is-gone")
  })

  it("falls back to a complete fresh config when the value is not an object", () => {
    for (const stored of [null, "not a config", 42, ["still", "not", "a", "config"]]) {
      const { config, resetSections } = recoverConfig(stored)

      // Sections with a schema-level default parse from `undefined`; the rest
      // are explicitly reset, providers among them.
      expect(resetSections).toContain("providersConfig")
      expect(resetSections).toContain("language")
      expect(CONFIG_SECTION_KEYS).toEqual(expect.arrayContaining(resetSections))
      expect(configSchema.safeParse(config).success).toBe(true)
      expect(config.providersConfig.length).toBeGreaterThan(0)
    }
  })

  it("always returns a document the schema accepts", () => {
    const brokenDocuments: unknown[] = [
      {},
      { ...structuredClone(DEFAULT_CONFIG), glossary: { enabled: "nope" } },
      { ...structuredClone(DEFAULT_CONFIG), providersConfig: "nope" },
      { ...structuredClone(DEFAULT_CONFIG), videoSubtitles: null, inputTranslation: 7 },
    ]

    for (const stored of brokenDocuments) {
      expect(configSchema.safeParse(recoverConfig(stored).config).success).toBe(true)
    }
  })
})
