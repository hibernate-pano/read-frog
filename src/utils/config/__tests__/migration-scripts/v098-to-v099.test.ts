import { describe, expect, it } from "vitest"
import { LLM_PROVIDER_TYPES } from "@/types/config/provider"
import { migrate } from "../../migration-scripts/v098-to-v099"

/** Stored shapes, not the current schema — typed `any` like the migration they feed. */
function configWith(providersConfig: any[]): any {
  return { uiLanguage: "zh-CN", providersConfig }
}

/** A provider stored before descriptions were persisted: it has no `description`. */
const customEndpoint = {
  id: "custom-endpoint",
  name: "My endpoint",
  enabled: true,
  provider: "openai-compatible",
  baseURL: "https://example.com/v1",
}

const microsoftTranslate = {
  id: "microsoft-translate-default",
  enabled: true,
  provider: "microsoft-translate",
}

describe("v098 to v099 migration", () => {
  it("fills in the description a stored provider never got", () => {
    const migrated = migrate(configWith([customEndpoint]))

    expect(migrated.providersConfig[0].description).toBe(
      "Connect to a custom endpoint compatible with the OpenAI Chat Completions API",
    )
  })

  it("keeps every other field of the provider it fills", () => {
    const migrated = migrate(configWith([customEndpoint]))

    expect(migrated.providersConfig[0]).toEqual({
      ...customEndpoint,
      description: expect.any(String),
    })
  })

  it("leaves providers whose type has no description alone", () => {
    const migrated = migrate(configWith([customEndpoint, microsoftTranslate]))

    expect(migrated.providersConfig[1]).not.toHaveProperty("description")
  })

  it("does not overwrite a description the user wrote", () => {
    const config = configWith([{ ...customEndpoint, description: "my own wording" }])

    expect(migrate(config).providersConfig[0].description).toBe("my own wording")
  })

  it("treats an emptied description as one to fill", () => {
    const config = configWith([{ ...customEndpoint, description: "" }])

    expect(migrate(config).providersConfig[0].description).toBe(
      "Connect to a custom endpoint compatible with the OpenAI Chat Completions API",
    )
  })

  it("is idempotent and returns the config by identity when nothing needs filling", () => {
    const once = migrate(configWith([customEndpoint]))
    const twice = migrate(once)

    expect(twice).toEqual(once)
    expect(twice).toBe(once)
  })

  it("covers every provider type this build has, so no type can be stored without a description", () => {
    const config = {
      providersConfig: LLM_PROVIDER_TYPES.map((provider, index) => ({
        id: `p${index}`,
        name: provider,
        enabled: true,
        provider,
      })),
    }

    const migrated = migrate(config)

    for (const providerConfig of migrated.providersConfig) {
      expect(providerConfig.description).toEqual(expect.any(String))
      expect(providerConfig.description.length).toBeGreaterThan(0)
    }
  })

  it("returns non-config input untouched", () => {
    expect(migrate(null)).toBeNull()
    expect(migrate({ providersConfig: "not an array" })).toEqual({
      providersConfig: "not an array",
    })
  })
})
