import { describe, expect, it } from "vitest"
import { migrateConfig } from "../../migration"
import { migrate } from "../../migration-scripts/v122-to-v123"
import { testSeries as v122TestSeries } from "../example/v122"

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

describe("v122 to v123 migration", () => {
  it("returns the config by identity: this fork seeds no sponsor provider", () => {
    const config = configWith([openai])

    expect(migrate(config)).toBe(config)
  })

  it("does not add a provider to an empty list", () => {
    const config = configWith([])

    expect(migrate(config)).toBe(config)
  })

  it("leaves a card already pointed at the sponsor's endpoint alone", () => {
    // Someone may have added the endpoint by hand before upstream shipped the
    // preset. This step no longer knows about it, so it must not touch the card.
    const config = configWith([
      {
        ...openai,
        id: "my-endpoint",
        provider: "openai-compatible",
        baseURL: "https://cn.ifapi.org/v1",
      },
    ])

    expect(migrate(config)).toBe(config)
  })

  it("keeps every v122 fixture valid through the rest of the chain", async () => {
    for (const [seriesId, series] of Object.entries(v122TestSeries)) {
      const config = structuredClone(series.config)
      const migrated = migrate(config)

      expect({ seriesId, identity: migrated === config }).toEqual({ seriesId, identity: true })
      await expect(migrateConfig(migrated, 123)).resolves.toBeDefined()
    }
  })

  it("returns non-config input untouched", () => {
    expect(migrate(null)).toBeNull()
    expect(migrate({ providersConfig: "not an array" })).toEqual({
      providersConfig: "not an array",
    })
  })
})
