import { describe, expect, it } from "vitest"
import { testSeries } from "@/utils/config/__tests__/example/v121"
import { migrateConfig } from "@/utils/config/migration"
import { configSchema } from "../config"

const FROM_VERSION = 121

async function migrateFixture(seriesId: string) {
  const config = structuredClone(testSeries[seriesId]!.config)
  return await migrateConfig(config, FROM_VERSION)
}

// A config written before language tags existed goes through the migration
// chain before anything parses it — the background runs it at startup, and
// every context reads the result. These checks are on that result: the chain's
// own output must be something the current schema accepts.
describe("configSchema on a config from before language tags", () => {
  it.each(Object.keys(testSeries))("reads %s as the migration writes it", async (seriesId) => {
    const parsed = configSchema.safeParse(await migrateFixture(seriesId))

    expect(parsed.error).toBeUndefined()
  })

  it("reads every field that holds a language", async () => {
    const config = structuredClone(testSeries["complex-config-from-v020"]!.config)
    config.translationHub = { ...config.translationHub, sourceCode: "spa", targetCode: "por" }
    config.inputTranslation = { ...config.inputTranslation, fromLang: "jpn", toLang: "cmn-Hant" }
    config.pageTranslation.page = {
      ...config.pageTranslation.page,
      autoTranslateLanguages: ["por", "cmn"],
      skipLanguages: ["yue", "zsm"],
    }

    const parsed = configSchema.parse(await migrateConfig(config, FROM_VERSION))

    expect(parsed.translationHub).toMatchObject({ sourceCode: "es", targetCode: "pt-BR" })
    expect(parsed.inputTranslation).toMatchObject({ fromLang: "ja", toLang: "zh-Hant" })
    expect(parsed.pageTranslation.page.autoTranslateLanguages).toEqual(["pt-BR", "zh-Hans"])
    expect(parsed.pageTranslation.page.skipLanguages).toEqual(["yue", "ms"])
  })

  it("still rejects a language that is neither a tag nor a known code", async () => {
    const migrated = await migrateFixture("complex-config-from-v020")
    migrated.language = { ...migrated.language, targetCode: "xx-Unknown" } as never

    expect(configSchema.safeParse(migrated).success).toBe(false)
  })
})
