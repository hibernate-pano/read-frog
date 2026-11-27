import type { ZodType } from "zod"
import type { Config, ConfigSectionKey } from "@/types/config/config"
import type { ProvidersConfig } from "@/types/config/provider"
import { storage } from "#imports"
import { configSchema, configSections, CONFIG_SECTION_KEYS } from "@/types/config/config"
import { providerConfigItemSchema } from "@/types/config/provider"
import {
  buildFreshDefaultConfig,
  CONFIG_STORAGE_KEY,
  DEFAULT_CONFIG,
} from "@/utils/constants/config"
import { readConfigBackup } from "./backup"

/**
 * Reading a stored config this build cannot fully parse.
 *
 * Recovery is per section: a section that parses is kept exactly as stored, and
 * only the sections that do not are replaced with defaults. One unreadable field
 * therefore costs that section — never the reader's providers, glossary, language
 * pair or anything else that still parses.
 *
 * This never writes. The document on disk is left untouched; the recovered value
 * is a view for the current run. A writer that later replaces the document must
 * back the original up first (see `backupInvalidStoredConfig` in `storage.ts`).
 */

export interface ConfigRecovery {
  config: Config
  /** Sections whose stored value could not be read and were replaced with defaults. */
  resetSections: ConfigSectionKey[]
  /** Provider rows dropped while salvaging an otherwise unreadable providers list. */
  droppedProviderRows: number
}

export function recoverConfig(raw: unknown): ConfigRecovery {
  const document = isRecord(raw) ? raw : {}
  const sections = {} as Record<ConfigSectionKey, unknown>
  const resetSections: ConfigSectionKey[] = []
  let droppedProviderRows = 0

  for (const key of CONFIG_SECTION_KEYS) {
    const schema = configSections[key] as ZodType
    const parsed = schema.safeParse(document[key])
    if (parsed.success) {
      sections[key] = parsed.data
      continue
    }

    if (key === "providersConfig") {
      const salvaged = salvageProvidersConfig(document[key])
      if (salvaged) {
        sections[key] = salvaged.providers
        droppedProviderRows = salvaged.dropped
        continue
      }
    }

    sections[key] = structuredClone(DEFAULT_CONFIG[key])
    resetSections.push(key)
  }

  const parsed = configSchema.safeParse(sections)
  if (!parsed.success) {
    // Every section parsed on its own, so this is unreachable in practice. If it
    // ever happens, falling back to a complete fresh config is still safer than
    // handing callers a document that cannot be used at all.
    return {
      config: buildFreshDefaultConfig(),
      resetSections: [...CONFIG_SECTION_KEYS],
      droppedProviderRows,
    }
  }

  return { config: parsed.data, resetSections, droppedProviderRows }
}

/**
 * Keep the provider rows that still parse instead of resetting the whole list.
 *
 * Providers carry the reader's endpoints, keys and model choices, so a single
 * malformed row must not take the others with it. Duplicate ids/names (the only
 * cross-row rule `providersConfigSchema` enforces) keep their first occurrence.
 */
function salvageProvidersConfig(
  value: unknown,
): { providers: ProvidersConfig; dropped: number } | null {
  if (!Array.isArray(value)) {
    return null
  }

  const providers: ProvidersConfig = []
  const ids = new Set<string>()
  const names = new Set<string>()
  let dropped = 0

  for (const row of value) {
    const parsed = providerConfigItemSchema.safeParse(row)
    if (!parsed.success || ids.has(parsed.data.id) || names.has(parsed.data.name)) {
      dropped++
      continue
    }
    ids.add(parsed.data.id)
    names.add(parsed.data.name)
    providers.push(parsed.data)
  }

  return providers.length > 0 ? { providers, dropped } : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/* ──────────────────────────────
  The notice the reader sees
  ────────────────────────────── */

export const CONFIG_RECOVERY_NOTICE_KEY = "configRecoveryNotice"

export interface ConfigRecoveryNotice {
  recoveredAt: number
  /** Sections that could not be read and are using defaults for now. */
  resetSections: ConfigSectionKey[]
  /** Provider rows dropped while salvaging an otherwise unreadable providers list. */
  droppedProviderRows: number
  /** A preserved copy of the previous document, when a write has already replaced it. */
  backupKey: `local:${string}` | null
}

export async function readConfigRecoveryNotice(): Promise<ConfigRecoveryNotice | null> {
  const notice = await storage.getItem<ConfigRecoveryNotice>(`local:${CONFIG_RECOVERY_NOTICE_KEY}`)
  if (!notice || !Array.isArray(notice.resetSections)) {
    return null
  }
  return {
    recoveredAt: notice.recoveredAt,
    resetSections: notice.resetSections,
    // Notices written before the count existed are read as "none dropped".
    droppedProviderRows: notice.droppedProviderRows ?? 0,
    backupKey: notice.backupKey ?? null,
  }
}

export async function writeConfigRecoveryNotice(input: {
  resetSections: ConfigSectionKey[]
  droppedProviderRows?: number
  backupKey: `local:${string}` | null
}): Promise<ConfigRecoveryNotice> {
  const notice: ConfigRecoveryNotice = {
    recoveredAt: Date.now(),
    resetSections: input.resetSections,
    droppedProviderRows: input.droppedProviderRows ?? 0,
    backupKey: input.backupKey,
  }
  await storage.setItem<ConfigRecoveryNotice>(`local:${CONFIG_RECOVERY_NOTICE_KEY}`, notice)
  return notice
}

export async function clearConfigRecoveryNotice(): Promise<void> {
  await storage.removeItem(`local:${CONFIG_RECOVERY_NOTICE_KEY}`)
}

/**
 * The bytes the notice's download button offers: the backup taken before a write
 * replaced the document, or — when recovery has not written anything — the
 * untouched stored document itself.
 *
 * The stored notice wins over the one the caller holds: a panel can keep a
 * notice it read before a write path replaced the document and recorded a
 * backup, and downloading the live document in that state would hand the reader
 * the replacement instead of the original. When the stored notice is gone, the
 * caller's copy is the only remaining knowledge of its backup.
 */
export async function readConfigRecoverySource(notice: ConfigRecoveryNotice): Promise<unknown> {
  const fresh = await readConfigRecoveryNotice()
  const effective = fresh ?? notice
  if (effective.backupKey) {
    const backup = await readConfigBackup(effective.backupKey)
    return backup?.config ?? null
  }
  return storage.getItem<unknown>(`local:${CONFIG_STORAGE_KEY}`)
}
