import type { Config } from "@/types/config/config"
import type { ConfigMeta, ConfigValueAndMeta } from "@/types/config/meta"
import { storage } from "#imports"
import { configSchema } from "@/types/config/config"
import { createLogger } from "@/utils/logging/logger"
import { CONFIG_SCHEMA_VERSION, CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "../constants/config"
import { createConfigBackup } from "./backup"
import { recoverConfig, writeConfigRecoveryNotice, type ConfigRecovery } from "./recovery"

const log = createLogger("config/storage")

let didReportInvalidStoredConfig = false

export interface StoredConfigSnapshot {
  /** The document exactly as stored, or null when there is none. */
  rawConfig: unknown
  /** The usable view: stored sections that parse, defaults for those that do not. */
  config: Config
  /** Whether the stored document parsed as-is. */
  isValid: boolean
  recovery: ConfigRecovery | null
}

/**
 * Read the stored config without ever replacing it.
 *
 * A document that no longer parses is recovered per section, so one unreadable
 * field costs that section only. The original stays on disk for the next write
 * path to preserve (see `backupInvalidStoredConfig`).
 */
export async function readStoredConfig(): Promise<StoredConfigSnapshot> {
  const rawConfig = await storage.getItem<unknown>(`local:${CONFIG_STORAGE_KEY}`)
  if (rawConfig === null || rawConfig === undefined) {
    return { rawConfig: null, config: DEFAULT_CONFIG, isValid: false, recovery: null }
  }

  const parsedConfig = configSchema.safeParse(rawConfig)
  if (parsedConfig.success) {
    return { rawConfig, config: parsedConfig.data, isValid: true, recovery: null }
  }

  const recovery = recoverConfig(rawConfig)
  if (!didReportInvalidStoredConfig) {
    didReportInvalidStoredConfig = true
    log.error("Config is invalid; reading every section that can still be read", {
      resetSections: recovery.resetSections,
    })
  }
  return { rawConfig, config: recovery.config, isValid: false, recovery }
}

/**
 * Preserve a stored config that no longer parses before a writer replaces it.
 *
 * Returns the backup key, or null when the stored document is absent or valid.
 * Throws when the backup cannot be written — callers must not overwrite in that
 * case, or the reader's settings would be gone with no copy.
 */
export async function backupInvalidStoredConfig(
  rawConfig: unknown,
): Promise<`local:${string}` | null> {
  if (rawConfig === null || rawConfig === undefined || configSchema.safeParse(rawConfig).success) {
    return null
  }

  const backup = await createConfigBackup(rawConfig)
  const recovery = recoverConfig(rawConfig)
  await writeConfigRecoveryNotice({
    resetSections: recovery.resetSections,
    droppedProviderRows: recovery.droppedProviderRows,
    backupKey: backup.key,
  })
  return backup.key
}

export async function getLocalConfig() {
  const { rawConfig, config } = await readStoredConfig()
  if (rawConfig === null || rawConfig === undefined) {
    log.warn("No config found in storage")
    return null
  }
  return config
}

export async function setLocalConfig(config: Config) {
  const parsedConfig = configSchema.safeParse(config)
  if (!parsedConfig.success) {
    throw new Error("Config is invalid")
  }
  await backupInvalidStoredConfig(await storage.getItem<unknown>(`local:${CONFIG_STORAGE_KEY}`))
  await storage.setItem<Config>(`local:${CONFIG_STORAGE_KEY}`, parsedConfig.data)
  await storage.setMeta<Partial<ConfigMeta>>(`local:${CONFIG_STORAGE_KEY}`, {
    lastModifiedAt: Date.now(),
  })
}

export async function getLocalConfigAndMeta(): Promise<ConfigValueAndMeta> {
  try {
    const [config, meta] = await Promise.all([
      storage.getItem<Config>(`local:${CONFIG_STORAGE_KEY}`),
      storage.getMeta<ConfigMeta>(`local:${CONFIG_STORAGE_KEY}`),
    ])

    if (!config) {
      throw new Error("Local config not found")
    }

    const parsedConfig = configSchema.safeParse(config)
    if (!parsedConfig.success) {
      throw new Error("Local config is invalid")
    }

    return {
      value: parsedConfig.data,
      meta: {
        schemaVersion: meta?.schemaVersion ?? CONFIG_SCHEMA_VERSION,
        lastModifiedAt: meta?.lastModifiedAt ?? Date.now(),
      },
    }
  } catch (error) {
    log.error("Failed to get local config", { error })
    throw error
  }
}

export async function setLocalConfigAndMeta(config: Config, meta: Partial<ConfigMeta>) {
  const lastModifiedAt = meta.lastModifiedAt ?? Date.now()
  const parsedConfig = configSchema.safeParse(config)
  if (!parsedConfig.success) {
    throw new Error("Config is invalid")
  }
  await backupInvalidStoredConfig(await storage.getItem<unknown>(`local:${CONFIG_STORAGE_KEY}`))
  await storage.setItem<Config>(`local:${CONFIG_STORAGE_KEY}`, parsedConfig.data)
  await storage.setMeta<Partial<ConfigMeta>>(`local:${CONFIG_STORAGE_KEY}`, {
    ...meta,
    lastModifiedAt,
  })
}
