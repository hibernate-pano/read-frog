import { storage } from "#imports"
import { BACKUP_ID_PREFIX, MAX_BACKUPS_COUNT } from "@/utils/constants/backup"

/**
 * Backups of a stored config that a writer is about to replace.
 *
 * A backup is written only when the document on disk no longer parses — that is,
 * exactly when the write would otherwise be the reader's last chance to keep it.
 * Each backup is a plain item at `local:config.backup.<timestamp>` and can be read
 * back with `readConfigBackup`, so nothing here is write-only.
 */

/** An index of the backups on disk, newest last. Only used to prune. */
const BACKUP_INDEX_KEY = `${BACKUP_ID_PREFIX}Index`

export interface ConfigBackupRecord {
  /** Full storage key, `local:config.backup.<timestamp>`. */
  key: `local:${string}`
  savedAt: number
}

export interface ConfigBackup extends ConfigBackupRecord {
  config: unknown
}

export function buildConfigBackupKey(savedAt: number): `local:${string}` {
  return `local:${BACKUP_ID_PREFIX}.${savedAt}`
}

/**
 * Preserve `config` under a timestamped key and prune the oldest backups beyond
 * `MAX_BACKUPS_COUNT`. Throws if the backup cannot be written — callers must
 * treat that as "do not overwrite the original".
 */
export async function createConfigBackup(
  config: unknown,
  savedAt: number = Date.now(),
): Promise<ConfigBackupRecord> {
  const record: ConfigBackupRecord = { key: buildConfigBackupKey(savedAt), savedAt }
  await storage.setItem<ConfigBackup>(record.key, { ...record, config })

  const existing = await listConfigBackups()
  const records = [...existing.filter((entry) => entry.key !== record.key), record].sort(
    (a, b) => a.savedAt - b.savedAt,
  )
  const kept = records.slice(-MAX_BACKUPS_COUNT)
  const dropped = records.slice(0, records.length - kept.length)

  for (const entry of dropped) {
    await storage.removeItem(entry.key)
  }
  await storage.setItem<ConfigBackupRecord[]>(`local:${BACKUP_INDEX_KEY}`, kept)

  return record
}

/** The backup stored under `key`, or null when it is missing or unreadable. */
export async function readConfigBackup(key: `local:${string}`): Promise<ConfigBackup | null> {
  const backup = await storage.getItem<ConfigBackup>(key)
  if (!backup || typeof backup !== "object" || !("config" in backup)) {
    return null
  }
  return backup
}

/** Every backup this profile knows about, oldest first. */
export async function listConfigBackups(): Promise<ConfigBackupRecord[]> {
  const records = await storage.getItem<ConfigBackupRecord[]>(`local:${BACKUP_INDEX_KEY}`)
  if (!Array.isArray(records)) {
    return []
  }
  return records.filter(
    (record): record is ConfigBackupRecord =>
      typeof record?.key === "string" && typeof record.savedAt === "number",
  )
}
