import type { Config } from "@/types/config/config"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { isAPIProviderConfig } from "@/types/config/provider"
import { CONFIG_SCHEMA_VERSION, DEFAULT_CONFIG } from "@/utils/constants/config"
import { OPENAI_COMPATIBLE_PROVIDER_ID } from "@/utils/constants/providers"

const getItemMock = vi.fn<(...args: any[]) => any>()
const getMetaMock = vi.fn<(...args: any[]) => any>()
const setItemMock = vi.fn<(...args: any[]) => any>()
const setMetaMock = vi.fn<(...args: any[]) => any>()
const runMigrationMock = vi.fn<(...args: any[]) => any>()

vi.mock("#imports", () => ({
  storage: {
    getItem: getItemMock,
    getMeta: getMetaMock,
    setItem: setItemMock,
    setMeta: setMetaMock,
  },
}))

vi.mock("wxt/utils/storage", () => ({
  storage: {
    getItem: getItemMock,
    getMeta: getMetaMock,
    setItem: setItemMock,
    setMeta: setMetaMock,
  },
}))

vi.mock("../migration", () => ({
  runMigration: runMigrationMock,
}))

function buildStableConfig(): Config {
  const config = structuredClone(DEFAULT_CONFIG)
  config.providersConfig = config.providersConfig.map((providerConfig) => {
    if (!isAPIProviderConfig(providerConfig)) {
      return providerConfig
    }

    const apiKeyEnvName = `WXT_${providerConfig.provider.toUpperCase()}_API_KEY`
    const envApiKey = import.meta.env[apiKeyEnvName] as string | undefined
    if (!envApiKey) {
      return providerConfig
    }

    return {
      ...providerConfig,
      apiKey: envApiKey,
    }
  })
  return config
}

describe("initializeConfig", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    setItemMock.mockResolvedValue(undefined)
    setMetaMock.mockResolvedValue(undefined)
    runMigrationMock.mockImplementation(async (_nextVersion: number, config: Config) => config)
  })

  function translateProviderIdsOf(config: Config) {
    return [
      config.pageTranslation.providerId,
      config.selectionToolbar.features.translate.providerId,
      config.inputTranslation.providerId,
      config.videoSubtitles.providerId,
    ]
  }

  it("does not write when config and meta are already up to date", async () => {
    const config = buildStableConfig()
    getItemMock.mockResolvedValueOnce(config)
    getMetaMock.mockResolvedValueOnce({
      schemaVersion: CONFIG_SCHEMA_VERSION,
      lastModifiedAt: 123,
    })

    const { initializeConfig } = await import("../init")
    await initializeConfig()

    expect(runMigrationMock).not.toHaveBeenCalled()
    expect(setItemMock).not.toHaveBeenCalled()
    expect(setMetaMock).not.toHaveBeenCalled()
  })

  it("writes config and meta when config is missing", async () => {
    getItemMock.mockResolvedValueOnce(null)
    getMetaMock.mockResolvedValueOnce(null)

    const { initializeConfig } = await import("../init")
    await initializeConfig()

    expect(setItemMock).toHaveBeenCalledTimes(1)
    expect(setItemMock).toHaveBeenCalledWith("local:config", expect.any(Object))
    const freshConfig = setItemMock.mock.calls[0]?.[1] as Config
    for (const providerId of ["openai-compatible-default", "anthropic-default", "google-default"]) {
      expect(freshConfig.providersConfig.find((provider) => provider.id === providerId)).toEqual(
        expect.objectContaining({ name: expect.any(String) }),
      )
    }
    // Exactly one provider ships enabled: the reader's own OpenAI-compatible
    // endpoint. The other two are there to be filled in. Ollama is a preset and
    // must not be written by a fresh install (ADR-005).
    expect(freshConfig.providersConfig.find((provider) => provider.id === "ollama-default")).toBe(
      undefined,
    )
    expect(freshConfig.providersConfig.filter((provider) => provider.enabled)).toHaveLength(1)
    expect(setMetaMock).toHaveBeenCalledTimes(1)
    expect(setMetaMock).toHaveBeenCalledWith(
      "local:config",
      expect.objectContaining({
        schemaVersion: CONFIG_SCHEMA_VERSION,
        lastModifiedAt: expect.any(Number),
      }),
    )
  })

  it("starts every translate feature on the reader's own provider", async () => {
    getItemMock.mockResolvedValueOnce(null)
    getMetaMock.mockResolvedValueOnce(null)

    const { initializeConfig } = await import("../init")
    const { isFreshInstall } = await initializeConfig()

    expect(isFreshInstall).toBe(true)
    const freshConfig = setItemMock.mock.calls[0]?.[1] as Config
    expect(translateProviderIdsOf(freshConfig)).toEqual([
      OPENAI_COMPATIBLE_PROVIDER_ID,
      OPENAI_COMPATIBLE_PROVIDER_ID,
      OPENAI_COMPATIBLE_PROVIDER_ID,
      OPENAI_COMPATIBLE_PROVIDER_ID,
    ])
  })

  it("does not report a fresh install when a stored config is reused", async () => {
    const config = buildStableConfig()
    getItemMock.mockResolvedValueOnce(config)
    getMetaMock.mockResolvedValueOnce({
      schemaVersion: CONFIG_SCHEMA_VERSION,
      lastModifiedAt: 123,
    })

    const { initializeConfig } = await import("../init")
    const { isFreshInstall } = await initializeConfig()

    expect(isFreshInstall).toBe(false)
  })

  it("reports recovery from an unparseable config as a fresh install so the provider probe reruns", async () => {
    getItemMock.mockResolvedValueOnce({ not: "a config" })
    getMetaMock.mockResolvedValueOnce({
      schemaVersion: CONFIG_SCHEMA_VERSION,
      lastModifiedAt: 123,
    })

    const { initializeConfig } = await import("../init")
    const { isFreshInstall } = await initializeConfig()

    expect(isFreshInstall).toBe(true)
    // Recovered, not rebuilt: the reader's document is left exactly as stored.
    expect(setItemMock.mock.calls.some(([key]) => key === "local:config")).toBe(false)
  })

  it("keeps an unreadable document on disk and records a visible notice", async () => {
    const config = buildStableConfig()
    const stored = {
      ...config,
      language: { ...config.language, targetCode: "ja" },
      contextMenu: { enabled: "sometimes" },
    }
    getItemMock.mockResolvedValueOnce(stored)
    getMetaMock.mockResolvedValueOnce({
      schemaVersion: CONFIG_SCHEMA_VERSION,
      lastModifiedAt: 123,
    })

    const { initializeConfig } = await import("../init")
    const { config: recovered, isFreshInstall } = await initializeConfig()

    // The readable sections still work this run; only the broken one is defaulted.
    expect(recovered.language.targetCode).toBe("ja")
    expect(recovered.contextMenu).toEqual(DEFAULT_CONFIG.contextMenu)
    expect(recovered.providersConfig).toEqual(config.providersConfig)
    expect(isFreshInstall).toBe(false)

    // Nothing was written over the reader's document — not the config, not its meta.
    expect(setItemMock.mock.calls.some(([key]) => key === "local:config")).toBe(false)
    expect(setMetaMock).not.toHaveBeenCalled()

    const notice = setItemMock.mock.calls.find(
      ([key]) => key === "local:configRecoveryNotice",
    )?.[1] as { resetSections: string[]; backupKey: string | null } | undefined
    expect(notice).toEqual(
      expect.objectContaining({ resetSections: ["contextMenu"], backupKey: null }),
    )
  })

  it("records how many provider rows recovery dropped in the notice", async () => {
    const config = buildStableConfig()
    const stored = {
      ...config,
      providersConfig: [...config.providersConfig, { id: "broken-row" }],
    }
    getItemMock.mockResolvedValueOnce(stored)
    getMetaMock.mockResolvedValueOnce({
      schemaVersion: CONFIG_SCHEMA_VERSION,
      lastModifiedAt: 123,
    })

    const { initializeConfig } = await import("../init")
    const { config: recovered } = await initializeConfig()

    // Every readable provider row survives; the notice says how many did not.
    expect(recovered.providersConfig).toEqual(config.providersConfig)

    const notice = setItemMock.mock.calls.find(
      ([key]) => key === "local:configRecoveryNotice",
    )?.[1] as { resetSections: string[]; droppedProviderRows: number } | undefined
    expect(notice).toEqual(expect.objectContaining({ resetSections: [], droppedProviderRows: 1 }))
  })

  it("treats an empty provider list as a legal config, not a recovery", async () => {
    const config = { ...buildStableConfig(), providersConfig: [] }
    getItemMock.mockResolvedValueOnce(config)
    getMetaMock.mockResolvedValueOnce({
      schemaVersion: CONFIG_SCHEMA_VERSION,
      lastModifiedAt: 123,
    })

    const { initializeConfig } = await import("../init")
    const { config: loaded, isFreshInstall } = await initializeConfig()

    expect(loaded.providersConfig).toEqual([])
    expect(isFreshInstall).toBe(false)
    expect(setItemMock).not.toHaveBeenCalled()
    expect(setMetaMock).not.toHaveBeenCalled()
  })

  it("does not persist a migration whose result cannot be read", async () => {
    const config = buildStableConfig()
    getItemMock.mockResolvedValueOnce({ ...config, contextMenu: { enabled: "sometimes" } })
    getMetaMock.mockResolvedValueOnce({
      schemaVersion: CONFIG_SCHEMA_VERSION - 1,
      lastModifiedAt: 888,
    })
    runMigrationMock.mockRejectedValueOnce(new Error("migration failed"))

    const { initializeConfig } = await import("../init")
    const { config: recovered } = await initializeConfig()

    expect(recovered.contextMenu).toEqual(DEFAULT_CONFIG.contextMenu)
    expect(setItemMock.mock.calls.some(([key]) => key === "local:config")).toBe(false)
    expect(setMetaMock).not.toHaveBeenCalled()
  })

  it("runs migration and persists migrated config once", async () => {
    const config = buildStableConfig()
    const migrated = {
      ...config,
      contextMenu: {
        ...config.contextMenu,
        enabled: false,
      },
    }
    getItemMock.mockResolvedValueOnce(config)
    getMetaMock.mockResolvedValueOnce({
      schemaVersion: CONFIG_SCHEMA_VERSION - 1,
      lastModifiedAt: 888,
    })
    runMigrationMock.mockResolvedValueOnce(migrated)

    const { initializeConfig } = await import("../init")
    await initializeConfig()

    expect(runMigrationMock).toHaveBeenCalledWith(CONFIG_SCHEMA_VERSION, config)
    expect(setItemMock).toHaveBeenCalledTimes(1)
    expect(setItemMock).toHaveBeenCalledWith("local:config", migrated)
    expect(setMetaMock).toHaveBeenCalledTimes(1)
    expect(setMetaMock).toHaveBeenCalledWith("local:config", {
      schemaVersion: CONFIG_SCHEMA_VERSION,
      lastModifiedAt: 888,
    })
  })

  it("stores the migrated config as parsed by the schema", async () => {
    const config = buildStableConfig()
    const migrated = {
      ...config,
      contextMenu: {
        ...config.contextMenu,
        enabled: false,
      },
    }
    getItemMock.mockResolvedValueOnce(config)
    getMetaMock.mockResolvedValueOnce({
      schemaVersion: CONFIG_SCHEMA_VERSION - 1,
      lastModifiedAt: 888,
    })
    runMigrationMock.mockResolvedValueOnce(migrated)

    const { initializeConfig } = await import("../init")
    await initializeConfig()

    const stored = setItemMock.mock.calls[0]?.[1] as Config
    expect(stored.contextMenu.enabled).toBe(false)
    // The parsed config is what is stored, so the defaults the schema fills in
    // are on disk too — not only in memory.
    expect(stored.siteRules).toEqual({ userRules: [], disabledBuiltInRules: [] })
    expect(stored.useOnlyMyKey).toEqual({ enabled: true })
  })

  it("only updates meta when config is unchanged but lastModifiedAt is missing", async () => {
    const config = buildStableConfig()
    getItemMock.mockResolvedValueOnce(config)
    getMetaMock.mockResolvedValueOnce({
      schemaVersion: CONFIG_SCHEMA_VERSION,
    })

    const { initializeConfig } = await import("../init")
    await initializeConfig()

    expect(setItemMock).not.toHaveBeenCalled()
    expect(setMetaMock).toHaveBeenCalledTimes(1)
    expect(setMetaMock).toHaveBeenCalledWith(
      "local:config",
      expect.objectContaining({
        schemaVersion: CONFIG_SCHEMA_VERSION,
        lastModifiedAt: expect.any(Number),
      }),
    )
  })
})
