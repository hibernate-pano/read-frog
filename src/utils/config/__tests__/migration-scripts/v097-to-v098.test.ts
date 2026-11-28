import { describe, expect, it } from "vitest"
import { migrateConfig } from "../../migration"
import { migrate } from "../../migration-scripts/v097-to-v098"
import { testSeries as v097TestSeries } from "../example/v097"

/** Stored shapes, not the current schema — typed `any` like the migration they feed. */
function configWith(providersConfig: any[]): any {
  return { uiLanguage: "zh-CN", providersConfig }
}

const openai = {
  id: "openai-default",
  name: "OpenAI",
  enabled: true,
  provider: "openai",
  model: { model: "gpt-6-luna", isCustomModel: false, customModel: null },
}

describe("v097 to v098 migration", () => {
  it("returns the config by identity: this fork seeds no sponsor provider", () => {
    const config = configWith([openai])

    expect(migrate(config)).toBe(config)
  })

  it("does not touch an empty provider list", () => {
    const config = configWith([])

    expect(migrate(config)).toBe(config)
  })

  it("keeps every v097 fixture valid through the rest of the chain", async () => {
    for (const [seriesId, series] of Object.entries(v097TestSeries)) {
      const config = structuredClone(series.config)
      const migrated = migrate(config)

      expect({ seriesId, identity: migrated === config }).toEqual({ seriesId, identity: true })
      // The pass-through must leave a config the later steps still understand.
      await expect(migrateConfig(migrated, 98)).resolves.toBeDefined()
    }
  })

  it("returns non-config input untouched", () => {
    expect(migrate(null)).toBeNull()
    expect(migrate("x")).toBe("x")
    expect(migrate({ providersConfig: "not an array" })).toEqual({
      providersConfig: "not an array",
    })
  })
})
