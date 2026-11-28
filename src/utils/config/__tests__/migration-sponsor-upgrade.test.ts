import type { Config } from "@/types/config/config"
import { describe, expect, it } from "vitest"
import { configSchema } from "@/types/config/config"
import { migrateConfig } from "../migration"
import { testSeries as v097TestSeries } from "./example/v097"
import { testSeries as v122TestSeries } from "./example/v122"

/**
 * Whole-chain guards for stored sponsor entries.
 *
 * The v097-to-v098 and v122-to-v123 steps used to seed a sponsor provider into
 * every stored config. They are pass-throughs now, so the chain never adds one;
 * what removes an entry a stored config already holds is the v131-to-v132
 * rebuild. A single-step test cannot see that interaction — the entry and every
 * reference to it have to survive several unrelated steps before being dropped —
 * so each case below starts at the version the seed was introduced at and runs
 * every step through `migrateConfig`.
 */

const JALAPENO_PROVIDER_ID = "jalapenocloud-default"
const IFAPI_PROVIDER_ID = "ifapi-default"
const DEFAULT_PROVIDER_ID = "openai-compatible-default"

/** The id, name, type or base URL of either sponsor entry. */
const SPONSOR_PATTERN = /jalapeno|ifapi/i

// The entry exactly as upstream seeded it at v098. A profile can hold one: the
// seed was idempotent and every later step left the entry in place.
const jalapenoProvider = {
  id: JALAPENO_PROVIDER_ID,
  name: "Jalapeno Cloud",
  enabled: true,
  provider: "jalapenocloud",
  baseURL: "https://api.jalapeno-cloud.ai/v1",
  model: { model: "DeepSeek-V4-Flash", isCustomModel: false, customModel: null },
  providerOptions: { chat_template_kwargs: { thinking: false } },
}

// The entry exactly as upstream seeded it at v123, appended to the list.
const ifapiProvider = {
  id: IFAPI_PROVIDER_ID,
  name: "IF API",
  enabled: true,
  provider: "ifapi",
  description: "GPT, Claude, Gemini and more, from 10% of list price",
  baseURL: "https://cn.ifapi.org/v1",
  model: { model: "gpt-6-luna", isCustomModel: false, customModel: null },
  providerOptions: { reasoning_effort: "none" },
}

function storedConfig(testSeries: Record<string, { config: any }>): Record<string, any> {
  return structuredClone(testSeries["complex-config-from-v020"]!.config)
}

/** Every place a stored config names the provider a feature should use. */
function featureProviderIds(config: Config): string[] {
  return [
    config.pageTranslation.providerId,
    config.videoSubtitles.providerId,
    config.inputTranslation.providerId,
    config.languageDetection.providerId,
    config.selectionToolbar.features.translate.providerId,
    ...(config.translationHub.selectedProviderIds ?? []),
  ].filter((providerId): providerId is string => typeof providerId === "string")
}

function expectNoSponsorResidue(config: Config) {
  const providerIds = new Set(config.providersConfig.map((provider) => provider.id))

  // No provider entry, under any field: id, name, type or base URL.
  expect(
    config.providersConfig.filter((provider) => SPONSOR_PATTERN.test(JSON.stringify(provider))),
  ).toEqual([])

  // No feature names a provider that is gone, and none names a sponsor.
  for (const providerId of featureProviderIds(config)) {
    expect(providerId).not.toMatch(SPONSOR_PATTERN)
    expect(providerIds.has(providerId)).toBe(true)
  }

  // And the chain's output is still something this build can load.
  const parsed = configSchema.safeParse(config)
  if (!parsed.success) {
    console.error(parsed.error.issues)
  }
  expect(parsed.success).toBe(true)
}

/** Points every feature reference at `providerId`, as a profile using the entry would. */
function pointEveryFeatureAt(config: Record<string, any>, providerId: string) {
  for (const holder of [
    config.pageTranslation,
    config.videoSubtitles,
    config.inputTranslation,
    config.languageDetection,
    config.selectionToolbar.features.translate,
  ]) {
    holder.providerId = providerId
  }
}

describe("upgrading a config that already holds a sponsor provider", () => {
  it("drops the v097 Jalapeno entry and every reference to it, and keeps the user's own providers", async () => {
    const config = storedConfig(v097TestSeries)
    config.providersConfig = [structuredClone(jalapenoProvider), ...config.providersConfig]
    pointEveryFeatureAt(config, JALAPENO_PROVIDER_ID)

    const migrated = await migrateConfig(config, 97)

    expectNoSponsorResidue(migrated)

    const providerIds = migrated.providersConfig.map((provider) => provider.id)
    expect(providerIds).toContain("openai-default")
    expect(providerIds).toContain("google-default")
    expect(providerIds).not.toContain(JALAPENO_PROVIDER_ID)
    // The reference that pointed at the sponsor lands on a provider that exists.
    expect(migrated.pageTranslation.providerId).toBe("openai-default")
  })

  it("falls back to the default provider when the v097 sponsor was the only provider", async () => {
    const config = storedConfig(v097TestSeries)
    config.providersConfig = [structuredClone(jalapenoProvider)]
    pointEveryFeatureAt(config, JALAPENO_PROVIDER_ID)

    const migrated = await migrateConfig(config, 97)

    expect(migrated.providersConfig).toEqual([
      expect.objectContaining({
        id: DEFAULT_PROVIDER_ID,
        enabled: true,
        provider: "openai-compatible",
      }),
    ])
    expectNoSponsorResidue(migrated)
    for (const providerId of featureProviderIds(migrated)) {
      expect(providerId).toBe(DEFAULT_PROVIDER_ID)
    }
  })

  it("does the same for a v122 config holding the IF API entry", async () => {
    const mixed = storedConfig(v122TestSeries)
    mixed.providersConfig = [...mixed.providersConfig, structuredClone(ifapiProvider)]
    pointEveryFeatureAt(mixed, IFAPI_PROVIDER_ID)
    mixed.translationHub.selectedProviderIds = [IFAPI_PROVIDER_ID, "openai-default"]

    const migratedMixed = await migrateConfig(mixed, 122)

    expectNoSponsorResidue(migratedMixed)
    const mixedProviderIds = migratedMixed.providersConfig.map((provider) => provider.id)
    expect(mixedProviderIds).toContain("openai-default")
    expect(mixedProviderIds).not.toContain(IFAPI_PROVIDER_ID)
    // The hub keeps the selection that still exists and drops the sponsor's.
    expect(migratedMixed.translationHub.selectedProviderIds).toEqual(["openai-default"])

    const onlySponsor = storedConfig(v122TestSeries)
    onlySponsor.providersConfig = [structuredClone(ifapiProvider)]
    pointEveryFeatureAt(onlySponsor, IFAPI_PROVIDER_ID)
    onlySponsor.translationHub.selectedProviderIds = [IFAPI_PROVIDER_ID]

    const migratedOnlySponsor = await migrateConfig(onlySponsor, 122)

    expect(migratedOnlySponsor.providersConfig).toEqual([
      expect.objectContaining({
        id: DEFAULT_PROVIDER_ID,
        enabled: true,
        provider: "openai-compatible",
      }),
    ])
    expectNoSponsorResidue(migratedOnlySponsor)
    expect(migratedOnlySponsor.translationHub.selectedProviderIds).toEqual([DEFAULT_PROVIDER_ID])
  })
})
