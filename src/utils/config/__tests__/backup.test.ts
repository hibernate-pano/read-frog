import type { ConfigRecoveryNotice } from "../recovery"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { MAX_BACKUPS_COUNT } from "@/utils/constants/backup"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { createConfigBackup, listConfigBackups, readConfigBackup } from "../backup"
import {
  clearConfigRecoveryNotice,
  readConfigRecoveryNotice,
  readConfigRecoverySource,
  writeConfigRecoveryNotice,
} from "../recovery"

const { memory, storageMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>()
  return {
    memory: store,
    storageMock: {
      getItem: vi.fn<(key: string) => Promise<unknown>>(async (key) => store.get(key) ?? null),
      setItem: vi.fn<(key: string, value: unknown) => Promise<void>>(async (key, value) => {
        store.set(key, value)
      }),
      removeItem: vi.fn<(key: string) => Promise<void>>(async (key) => {
        store.delete(key)
      }),
      getMeta: vi.fn<() => Promise<undefined>>(async () => undefined),
      setMeta: vi.fn<() => Promise<void>>(async () => {}),
    },
  }
})

vi.mock("#imports", () => ({ storage: storageMock }))
vi.mock("wxt/utils/storage", () => ({ storage: storageMock }))

const SAVED_AT = 1_700_000_000_000

beforeEach(() => {
  memory.clear()
  vi.clearAllMocks()
})

describe("config backups", () => {
  it("writes a backup under config.backup.<timestamp> and reads it back", async () => {
    const stored = {
      ...structuredClone(DEFAULT_CONFIG),
      contextMenu: { enabled: "sometimes" },
    }

    const record = await createConfigBackup(stored, SAVED_AT)

    expect(record.key).toBe(`local:config.backup.${SAVED_AT}`)
    await expect(readConfigBackup(record.key)).resolves.toEqual({
      key: record.key,
      savedAt: SAVED_AT,
      config: stored,
    })
  })

  it("returns null for a backup that is not there", async () => {
    await expect(readConfigBackup("local:config.backup.1")).resolves.toBeNull()
  })

  it("prunes the oldest backups beyond the limit", async () => {
    for (let index = 0; index < MAX_BACKUPS_COUNT + 2; index++) {
      await createConfigBackup({ index }, SAVED_AT + index)
    }

    const records = await listConfigBackups()

    expect(records).toHaveLength(MAX_BACKUPS_COUNT)
    expect(records[0]?.savedAt).toBe(SAVED_AT + 2)
    expect(memory.has(`local:config.backup.${SAVED_AT}`)).toBe(false)
    expect(memory.has(`local:config.backup.${SAVED_AT + 1}`)).toBe(false)
  })
})

describe("config recovery notice", () => {
  it("records the notice and offers the backup as its download source", async () => {
    const stored = { not: "a config" }
    const backup = await createConfigBackup(stored, SAVED_AT)

    await writeConfigRecoveryNotice({ resetSections: ["contextMenu"], backupKey: backup.key })
    const notice = await readConfigRecoveryNotice()

    expect(notice).toEqual(
      expect.objectContaining({ resetSections: ["contextMenu"], backupKey: backup.key }),
    )
    await expect(readConfigRecoverySource(notice!)).resolves.toEqual(stored)
  })

  it("records how many provider rows recovery had to drop", async () => {
    await writeConfigRecoveryNotice({
      resetSections: [],
      droppedProviderRows: 2,
      backupKey: null,
    })

    await expect(readConfigRecoveryNotice()).resolves.toEqual(
      expect.objectContaining({ droppedProviderRows: 2 }),
    )
  })

  it("reads a notice written before the count existed as none dropped", async () => {
    memory.set("local:configRecoveryNotice", {
      recoveredAt: SAVED_AT,
      resetSections: ["contextMenu"],
      backupKey: null,
    })

    await expect(readConfigRecoveryNotice()).resolves.toEqual(
      expect.objectContaining({ droppedProviderRows: 0 }),
    )
  })

  it("offers the untouched stored document when no write has happened yet", async () => {
    const stored = { still: "untouched" }
    memory.set("local:config", stored)

    const notice = await writeConfigRecoveryNotice({ resetSections: [], backupKey: null })

    await expect(readConfigRecoverySource(notice)).resolves.toEqual(stored)
  })

  it("downloads the backup recorded on disk even when the panel holds a stale notice", async () => {
    const original = { original: true }
    const backup = await createConfigBackup(original, SAVED_AT)
    // The write path replaced the document and recorded the backup after the
    // panel had already read its notice without one.
    memory.set("local:config", { replaced: true })
    await writeConfigRecoveryNotice({ resetSections: ["contextMenu"], backupKey: backup.key })
    const staleNotice: ConfigRecoveryNotice = {
      recoveredAt: 0,
      resetSections: ["contextMenu"],
      droppedProviderRows: 0,
      backupKey: null,
    }

    await expect(readConfigRecoverySource(staleNotice)).resolves.toEqual(original)
  })

  it("follows the panel's notice when the stored one is gone", async () => {
    const original = { original: true }
    const backup = await createConfigBackup(original, SAVED_AT)
    const staleNotice: ConfigRecoveryNotice = {
      recoveredAt: 0,
      resetSections: [],
      droppedProviderRows: 0,
      backupKey: backup.key,
    }

    // No notice on disk: the panel's own copy is the only knowledge of the backup.
    await expect(readConfigRecoverySource(staleNotice)).resolves.toEqual(original)
  })

  it("returns null when the notice names a backup that no longer exists", async () => {
    const staleNotice: ConfigRecoveryNotice = {
      recoveredAt: 0,
      resetSections: [],
      droppedProviderRows: 0,
      backupKey: "local:config.backup.404",
    }

    await expect(readConfigRecoverySource(staleNotice)).resolves.toBeNull()
  })

  it("clears the notice when the reader dismisses it", async () => {
    await writeConfigRecoveryNotice({ resetSections: [], backupKey: null })

    await clearConfigRecoveryNotice()

    await expect(readConfigRecoveryNotice()).resolves.toBeNull()
  })
})
