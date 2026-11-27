import type { Config } from "@/types/config/config"
import type { ConfigMeta } from "@/types/config/meta"
import { storage } from "#imports"
import { configSchema } from "@/types/config/config"
import { isAPIProviderConfig } from "@/types/config/provider"
import { initI18n } from "@/utils/i18n"
import { createLogger } from "@/utils/logging/logger"
import {
  buildFreshDefaultConfig,
  CONFIG_SCHEMA_VERSION,
  CONFIG_STORAGE_KEY,
  DEFAULT_CONFIG,
} from "../constants/config"
import { runMigration } from "./migration"
import { recoverConfig, writeConfigRecoveryNotice } from "./recovery"

const log = createLogger("config/init")

export interface InitializeConfigResult {
  /**
   * The config this browser context should use. When the stored document could not be
   * read, this is the per-section recovery: readable sections as stored, defaults for
   * the rest, and nothing written back.
   */
  config: Config
  /**
   * The config was built from defaults in this run — either no stored value existed, or
   * the stored document had no readable providers section, so the setup a fresh install
   * needs (the provider probe) applies just the same. Callers use it to run one-time
   * setup that only makes sense on untouched defaults (see the background's `onInstalled`).
   */
  isFreshInstall: boolean
}

/**
 * Initialize the config, this function should only be called once in the background script
 * @returns The extension config
 */
export async function initializeConfig(): Promise<InitializeConfigResult> {
  const [storedConfig, configMeta] = await Promise.all([
    storage.getItem<Config>(`local:${CONFIG_STORAGE_KEY}`),
    storage.getMeta<ConfigMeta>(`local:${CONFIG_STORAGE_KEY}`),
  ])

  let config: Config
  let currentVersion: number
  let didConfigChange = false
  let isFreshInstall = false

  if (!storedConfig) {
    // Initialize locale before building defaults used by this browser context.
    await initI18n(DEFAULT_CONFIG.uiLanguage)
    config = buildFreshDefaultConfig()
    currentVersion = CONFIG_SCHEMA_VERSION
    didConfigChange = true
    isFreshInstall = true
  } else {
    config = storedConfig
    currentVersion = configMeta?.schemaVersion ?? 1
  }

  while (currentVersion < CONFIG_SCHEMA_VERSION) {
    const nextVersion = currentVersion + 1
    try {
      config = await runMigration(nextVersion, config)
      didConfigChange = true
      currentVersion = nextVersion
    } catch (error) {
      log.error("Config migration failed", { version: nextVersion, error })
      currentVersion = nextVersion
    }
  }

  const parsedConfig = configSchema.safeParse(config)
  let didRecoverConfig = false
  if (parsedConfig.success) {
    // Stored as every reader gets it: defaults filled in, the selection
    // toolbar's order and pins in step with its actions.
    config = parsedConfig.data
  } else {
    // Never write defaults over a document the reader still has. Keep the
    // original bytes on disk, read every section that still parses, and let the
    // reader know where the defaults came from.
    const recovery = recoverConfig(config)
    config = recovery.config
    didRecoverConfig = true
    isFreshInstall = recovery.resetSections.includes("providersConfig")
    log.error("Config is invalid; using an in-memory recovery", {
      resetSections: recovery.resetSections,
      droppedProviderRows: recovery.droppedProviderRows,
    })
    try {
      await writeConfigRecoveryNotice({
        resetSections: recovery.resetSections,
        droppedProviderRows: recovery.droppedProviderRows,
        backupKey: null,
      })
    } catch (error) {
      log.error("Failed to record the config recovery notice", { error })
    }
  }

  if (import.meta.env.DEV) {
    const apiKeyResult = applyAPIKeysFromEnv(config)
    config = apiKeyResult.config
    didConfigChange = didConfigChange || apiKeyResult.changed
  }

  const didMetaNeedUpdate =
    configMeta?.schemaVersion !== currentVersion || configMeta?.lastModifiedAt === undefined

  // A recovery is only an in-memory view of a document this build cannot read.
  // Writing it back would destroy the reader's original bytes, and advancing the
  // schema version would stop migrations from ever retrying — so neither happens
  // until a write path replaces the document, which backs it up first.
  if (!didRecoverConfig) {
    if (didConfigChange) {
      await storage.setItem<Config>(`local:${CONFIG_STORAGE_KEY}`, config)
    }

    if (didConfigChange || didMetaNeedUpdate) {
      await storage.setMeta<ConfigMeta>(`local:${CONFIG_STORAGE_KEY}`, {
        schemaVersion: currentVersion,
        lastModifiedAt: configMeta?.lastModifiedAt ?? Date.now(),
      })
    }
  }

  return { config, isFreshInstall }
}

function applyAPIKeysFromEnv(config: Config): { config: Config; changed: boolean } {
  let changed = false

  const providersConfig = config.providersConfig.map((providerConfig) => {
    if (!isAPIProviderConfig(providerConfig)) {
      return providerConfig
    }

    const apiKeyEnvName = `WXT_${providerConfig.provider.toUpperCase()}_API_KEY`
    const envApiKey = import.meta.env[apiKeyEnvName] as string | undefined
    if (!envApiKey || providerConfig.apiKey === envApiKey) {
      return providerConfig
    }

    changed = true
    return {
      ...providerConfig,
      apiKey: envApiKey,
    }
  })

  if (!changed) {
    return { config, changed: false }
  }

  return {
    config: {
      ...config,
      providersConfig,
    },
    changed: true,
  }
}
