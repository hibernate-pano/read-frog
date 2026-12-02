import { describe, expect, it } from "vitest"
import { CONFIG_SCHEMA_VERSION } from "@/utils/constants/config"
import { runMigration } from "../../migration"
import { migrate } from "../../migration-scripts/v132-to-v133"
import { testSeries as v037TestSeries } from "../example/v037"
import { testSeries as v132TestSeries } from "../example/v132"

function configsFromV132() {
  return Object.entries(v132TestSeries).map(([id, series]) => ({
    id,
    config: structuredClone(series.config),
  }))
}

describe("v132-to-v133 migration", () => {
  it("moves every floating button off the retired panel action", () => {
    for (const { config } of configsFromV132()) {
      const migrated = migrate(config)

      expect(migrated.floatingButton.clickAction).toBe("translate")
    }
  })

  it("leaves the rest of the config untouched", () => {
    const { config } = configsFromV132()[0]!
    const migrated = migrate(config)

    expect(migrated).toEqual({
      ...config,
      floatingButton: { ...config.floatingButton, clickAction: "translate" },
    })
  })

  it("brings a config from v037, where clickAction was introduced, all the way to translate", async () => {
    const migrated = await runMigration(
      CONFIG_SCHEMA_VERSION,
      structuredClone(v037TestSeries["complex-config-from-v020"]!.config),
    )

    expect(migrated.floatingButton.clickAction).toBe("translate")
  })

  it("is idempotent", () => {
    const { config } = configsFromV132()[0]!
    const once = migrate(config)

    expect(migrate(once)).toEqual(once)
  })
})
