import { describe, expect, it } from "vitest"
import { configSchema } from "@/types/config/config"
import { buildFreshDefaultConfig } from "@/utils/constants/config"
import { migrate } from "../../migration-scripts/v131-to-v132"
import { testSeries as v131TestSeries } from "../example/v131"

const OPENAI_COMPATIBLE = "openai-compatible-default"

/**
 * A v131 config in the shape a real user's storage has. It starts from a
 * frozen v131 fixture — so every section the schema requires is there — and
 * changes the parts this build deletes: a hosted Built-in AI id on every
 * feature, machine-translation services in the provider list, a hosted
 * OpenAI-compatible endpoint the user configured, and the sections that no
 * longer exist.
 */
function buildStoredV131Config() {
  const base = structuredClone(v131TestSeries["complex-config-from-v020"]!.config)

  return {
    ...base,
    providersConfig: [
      {
        id: "microsoft-translate-default",
        name: "Microsoft Translator",
        enabled: true,
        provider: "microsoft-translate",
      },
      {
        id: "google-translate-default",
        name: "Google Translate",
        enabled: true,
        provider: "google-translate",
      },
      {
        id: "jalapenocloud-default",
        name: "Jalapeno Cloud",
        enabled: true,
        provider: "jalapenocloud",
        description: "Hosted endpoint",
        baseURL: "https://api.jalapeno-cloud.ai/v1",
        apiKey: "sk-custom-prompt-key",
        model: { model: "DeepSeek-V4-Flash", isCustomModel: false, customModel: null },
        providerOptions: { chat_template_kwargs: { thinking: false } },
      },
      {
        id: "openai-default",
        name: "OpenAI",
        enabled: true,
        provider: "openai",
        apiKey: "sk-custom-prompt-key",
        baseURL: "https://api.openai.com/v1",
        reasoning: "none",
        model: { model: "use-custom-model", isCustomModel: true, customModel: "gpt-4o-mini" },
      },
      {
        id: "ifapi-default",
        name: "IF API",
        enabled: true,
        provider: "ifapi",
        description: "Sponsor endpoint",
        baseURL: "https://cn.ifapi.org/v1",
        model: { model: "gpt-6-luna", isCustomModel: false, customModel: null },
      },
    ],
    pageTranslation: { ...base.pageTranslation, providerId: "read-frog-ai:claude-haiku-5-5" },
    videoSubtitles: { ...base.videoSubtitles, providerId: "read-frog-ai:claude-haiku-5-5" },
    inputTranslation: { ...base.inputTranslation, providerId: "read-frog-ai:claude-haiku-5-5" },
    languageDetection: { mode: "llm", providerId: "read-frog-ai:claude-haiku-5-5" },
    selectionToolbar: {
      ...base.selectionToolbar,
      features: {
        translate: {
          enabled: true,
          providerId: "read-frog-ai:claude-haiku-5-5",
          shortcut: "Alt+T",
        },
        speak: { enabled: true },
      },
    },
    translationHub: {
      ...base.translationHub,
      selectedProviderIds: ["read-frog-ai:claude-haiku-5-5", "microsoft-translate-default"],
    },
    tts: { defaultVoice: "en-US-AriaNeural", rate: 1 },
    customActions: [],
    builtInAi: { models: {} },
    betaExperience: { enabled: false },
    sideContent: { width: 420 },
    siteRules: {
      userRules: [
        {
          id: "user-rule-1",
          matches: "example.com",
          excludeSelectors: [".no-translate"],
        },
      ],
      disabledBuiltInRules: ["built-in-rule-1"],
    },
  }
}

describe("v131-to-v132 migration", () => {
  // (a) A config holding providers this build deleted still parses afterwards.
  it("turns a stored config with deleted providers into one the schema accepts", () => {
    const migrated = migrate(buildStoredV131Config())

    const result = configSchema.safeParse(migrated)
    if (!result.success) {
      console.error(result.error.issues)
    }
    expect(result.success).toBe(true)
  })

  // (b) What the user typed is theirs: base URL and key survive, on a provider
  // this build can still call.
  it("keeps the base URL, key and model of a configured OpenAI-protocol provider", () => {
    const migrated = migrate(buildStoredV131Config())
    const openai = migrated.providersConfig.find(
      (provider: { id: string }) => provider.id === "openai-default",
    )

    expect(openai).toEqual(
      expect.objectContaining({
        provider: "openai-compatible",
        baseURL: "https://api.openai.com/v1",
        apiKey: "sk-custom-prompt-key",
        model: { model: "use-custom-model", isCustomModel: true, customModel: "gpt-4o-mini" },
      }),
    )
    // Fields the v132 schema would reject are gone.
    expect(openai.reasoning).toBeUndefined()
  })

  // (b2) The sponsor kinds are not repointed. Rewriting one to a default base
  // URL would send the user's key to an endpoint they never configured, so the
  // entry is dropped whole — base URL, key and model included.
  it("drops sponsor provider entries instead of repointing them", () => {
    const migrated = migrate(buildStoredV131Config())

    expect(migrated.providersConfig.map((provider: { id: string }) => provider.id)).toEqual([
      "openai-default",
    ])
    expect(
      migrated.providersConfig.some(
        (provider: { baseURL?: string }) =>
          provider.baseURL?.includes("jalapeno") || provider.baseURL?.includes("ifapi"),
      ),
    ).toBe(false)
  })

  it("drops the machine-translation services, which have no local equivalent", () => {
    const migrated = migrate(buildStoredV131Config())

    expect(migrated.providersConfig.map((provider: { id: string }) => provider.id)).toEqual([
      "openai-default",
    ])
  })

  // (c) Every reference that named a deleted provider lands on one that exists.
  it("resets every stale provider reference to a provider that exists", () => {
    const migrated = migrate(buildStoredV131Config())
    const validIds = new Set(
      migrated.providersConfig.map((provider: { id: string }) => provider.id),
    )

    for (const providerId of [
      migrated.pageTranslation.providerId,
      migrated.videoSubtitles.providerId,
      migrated.inputTranslation.providerId,
      migrated.languageDetection.providerId,
      migrated.selectionToolbar.features.translate.providerId,
    ]) {
      expect(validIds.has(providerId)).toBe(true)
    }
    expect(migrated.pageTranslation.providerId).toBe("openai-default")

    expect(migrated.translationHub.selectedProviderIds).toEqual(["openai-default"])
  })

  it("strips the sections this build no longer has, builtInAi included", () => {
    const oldConfig = buildStoredV131Config()
    const migrated = migrate(oldConfig)

    for (const key of ["tts", "customActions", "builtInAi", "betaExperience", "sideContent"]) {
      expect(key in migrated).toBe(false)
    }
    // Site rules stay: the built-in rules still run, so a user's own rules and
    // their disabled-built-in list must survive the upgrade untouched.
    expect(migrated.siteRules).toEqual(oldConfig.siteRules)
    expect(migrated.selectionToolbar).toEqual({
      enabled: oldConfig.selectionToolbar.enabled,
      disabledSelectionToolbarPatterns: [],
      opacity: oldConfig.selectionToolbar.opacity,
      placement: "followDirection",
      features: {
        translate: {
          enabled: true,
          providerId: "openai-default",
          shortcut: "Alt+T",
        },
      },
    })
  })

  it("adds the 只用我的 Key switch, on", () => {
    expect(migrate(buildStoredV131Config()).useOnlyMyKey).toEqual({ enabled: true })
  })

  // (d) Running it twice changes nothing the second time.
  it("is idempotent", () => {
    const once = migrate(buildStoredV131Config())
    const twice = migrate(structuredClone(once))

    expect(twice).toEqual(once)
  })

  it("returns an already-migrated config by identity", () => {
    const once = migrate(buildStoredV131Config())

    expect(migrate(once)).toBe(once)
  })

  it("keeps a config with no usable provider from failing its own schema", () => {
    const config = {
      ...buildStoredV131Config(),
      providersConfig: [
        {
          id: "microsoft-translate-default",
          name: "Microsoft Translator",
          enabled: true,
          provider: "microsoft-translate",
        },
      ],
    }

    const migrated = migrate(config)

    const result = configSchema.safeParse(migrated)
    if (!result.success) {
      console.error(result.error.issues)
    }
    expect(result.success).toBe(true)
    expect(migrated.providersConfig).toEqual([
      expect.objectContaining({
        id: OPENAI_COMPATIBLE,
        provider: "openai-compatible",
        enabled: true,
      }),
    ])
  })

  it("keeps the schema valid when the only enabled provider was dropped", () => {
    const config = {
      ...buildStoredV131Config(),
      providersConfig: [
        {
          id: "microsoft-translate-default",
          name: "Microsoft Translator",
          enabled: true,
          provider: "microsoft-translate",
        },
        {
          id: "openai-default",
          name: "OpenAI",
          enabled: false,
          provider: "openai",
          baseURL: "https://api.openai.com/v1",
          model: { model: "use-custom-model", isCustomModel: true, customModel: "gpt-4o-mini" },
        },
      ],
    }

    const migrated = migrate(config)

    const result = configSchema.safeParse(migrated)
    if (!result.success) {
      console.error(result.error.issues)
    }
    expect(result.success).toBe(true)
  })

  it("leaves a config that is already in v132 shape untouched", () => {
    const fresh = buildFreshDefaultConfig()

    expect(migrate(structuredClone(fresh))).toEqual(fresh)
  })

  // Every frozen v131 fixture goes through it too, so the migration is checked
  // against the real shapes the chain produced, not just the one above.
  it.each(Object.keys(v131TestSeries))("migrates the v131 fixture %s", (seriesId) => {
    const oldConfig = v131TestSeries[seriesId]!.config

    const migrated = migrate(structuredClone(oldConfig))

    const result = configSchema.safeParse(migrated)
    if (!result.success) {
      console.error(result.error.issues)
    }
    expect(result.success).toBe(true)
    expect(migrate(structuredClone(migrated))).toEqual(migrated)
  })
})
