import { describe, expect, it } from "vitest"
import { testSeries } from "@/utils/config/__tests__/example/v126"
import { migrateConfig } from "@/utils/config/migration"
import { configSchema } from "../config"

const FROM_VERSION = 126

async function migrateFixture(seriesId: string) {
  const config = structuredClone(testSeries[seriesId]!.config)
  return await migrateConfig(config, FROM_VERSION)
}

// A config written by an older version goes through the migration chain before
// anything parses it — the background runs it at startup, and every context
// reads the result. These checks are on that result: the chain's own output
// must be something the current schema accepts, with every provider id naming
// a provider this build actually ships.
describe("a config migrated from v126", () => {
  it.each(Object.keys(testSeries))("reads %s as the current schema", async (seriesId) => {
    const parsed = configSchema.safeParse(await migrateFixture(seriesId))

    expect(parsed.error).toBeUndefined()
  })

  it("names only providers the migrated config actually has", async () => {
    const parsed = configSchema.parse(await migrateFixture("complex-config-from-v020"))
    const ids = new Set(parsed.providersConfig.map((provider) => provider.id))

    expect(ids.has(parsed.pageTranslation.providerId)).toBe(true)
    expect(ids.has(parsed.videoSubtitles.providerId)).toBe(true)
    expect(ids.has(parsed.inputTranslation.providerId)).toBe(true)
    expect(ids.has(parsed.languageDetection.providerId ?? "")).toBe(true)
    expect(ids.has(parsed.selectionToolbar.features.translate.providerId ?? "")).toBe(true)
    for (const id of parsed.translationHub.selectedProviderIds ?? []) {
      expect(ids.has(id)).toBe(true)
    }
  })

  it("keeps only the provider kinds this build talks to", async () => {
    const parsed = configSchema.parse(await migrateFixture("complex-config-from-v020"))

    for (const provider of parsed.providersConfig) {
      expect(["openai-compatible", "anthropic", "google", "ollama"]).toContain(provider.provider)
    }
  })
})
