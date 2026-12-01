import type { Config } from "@/types/config/config"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import { readConfigBackup } from "../backup"
import { CONFIG_RECOVERY_NOTICE_KEY, readConfigRecoveryNotice } from "../recovery"
import {
  backupInvalidStoredConfig,
  getLocalConfig,
  readStoredConfig,
  setLocalConfig,
} from "../storage"

const { memory, writtenKeys, storageMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>()
  const keys: string[] = []
  return {
    memory: store,
    writtenKeys: keys,
    storageMock: {
      getItem: vi.fn<(key: string) => Promise<unknown>>(async (key) => store.get(key) ?? null),
      setItem: vi.fn<(key: string, value: unknown) => Promise<void>>(async (key, value) => {
        keys.push(key)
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

function storedWithOneBrokenSection() {
  return {
    ...structuredClone(DEFAULT_CONFIG),
    language: { ...DEFAULT_CONFIG.language, targetCode: "ja" },
    contextMenu: { enabled: "sometimes" },
  }
}

beforeEach(() => {
  memory.clear()
  writtenKeys.length = 0
  vi.clearAllMocks()
})

describe("readStoredConfig", () => {
  it("reads the stored document as-is when it parses", async () => {
    memory.set(`local:${CONFIG_STORAGE_KEY}`, structuredClone(DEFAULT_CONFIG))

    const snapshot = await readStoredConfig()

    expect(snapshot.isValid).toBe(true)
    expect(snapshot.recovery).toBeNull()
    expect(snapshot.config).toEqual(DEFAULT_CONFIG)
  })

  it("reads a shape-invalid document as its readable sections plus defaults", async () => {
    memory.set(`local:${CONFIG_STORAGE_KEY}`, storedWithOneBrokenSection())

    const snapshot = await readStoredConfig()

    expect(snapshot.isValid).toBe(false)
    expect(snapshot.recovery?.resetSections).toEqual(["contextMenu"])
    expect(snapshot.config.language.targetCode).toBe("ja")
    expect(snapshot.config.contextMenu).toEqual(DEFAULT_CONFIG.contextMenu)
    // Reading never writes.
    expect(writtenKeys).toEqual([])
  })
})

describe("getLocalConfig", () => {
  it("returns null when nothing is stored", async () => {
    await expect(getLocalConfig()).resolves.toBeNull()
  })

  it("returns the recovered config instead of discarding the readable sections", async () => {
    memory.set(`local:${CONFIG_STORAGE_KEY}`, storedWithOneBrokenSection())

    const config = await getLocalConfig()

    expect(config?.language.targetCode).toBe("ja")
    expect(config?.contextMenu).toEqual(DEFAULT_CONFIG.contextMenu)
  })
})

describe("backupInvalidStoredConfig", () => {
  it("preserves an unreadable document under config.backup.<ts> before it can be replaced", async () => {
    const stored = storedWithOneBrokenSection()

    const backupKey = await backupInvalidStoredConfig(stored)

    expect(backupKey).toMatch(/^local:config\.backup\.\d+$/)
    await expect(readConfigBackup(backupKey!)).resolves.toEqual(
      expect.objectContaining({ config: stored }),
    )
    // The reader is told, and the backup is what the notice offers.
    const notice = await readConfigRecoveryNotice()
    expect(notice).toEqual(expect.objectContaining({ resetSections: ["contextMenu"], backupKey }))
  })

  it("records how many provider rows the backup's recovery dropped", async () => {
    const config = structuredClone(DEFAULT_CONFIG)
    const stored = {
      ...config,
      providersConfig: [...config.providersConfig, { id: "broken-row" }],
    }

    const backupKey = await backupInvalidStoredConfig(stored)

    await expect(readConfigRecoveryNotice()).resolves.toEqual(
      expect.objectContaining({ resetSections: [], droppedProviderRows: 1, backupKey }),
    )
  })

  it("does nothing for a document that parses", async () => {
    await expect(backupInvalidStoredConfig(structuredClone(DEFAULT_CONFIG))).resolves.toBeNull()
    expect(writtenKeys).toEqual([])
  })
})

describe("setLocalConfig", () => {
  it("backs the unreadable document up before writing the new one", async () => {
    const stored = storedWithOneBrokenSection()
    memory.set(`local:${CONFIG_STORAGE_KEY}`, stored)
    const next = { ...structuredClone(DEFAULT_CONFIG), contextMenu: { enabled: false } }

    await setLocalConfig(next)

    const backupIndex = writtenKeys.findIndex((key) => key.startsWith("local:config.backup."))
    const configIndex = writtenKeys.indexOf(`local:${CONFIG_STORAGE_KEY}`)
    expect(backupIndex).toBeGreaterThanOrEqual(0)
    expect(backupIndex).toBeLessThan(configIndex)
    expect(memory.get(`local:${CONFIG_STORAGE_KEY}`)).toEqual(next)
    expect(await readConfigRecoveryNotice()).toEqual(
      expect.objectContaining({ resetSections: ["contextMenu"] }),
    )
  })

  it("writes without a backup when the stored document parses", async () => {
    memory.set(`local:${CONFIG_STORAGE_KEY}`, structuredClone(DEFAULT_CONFIG))
    const next = { ...structuredClone(DEFAULT_CONFIG), contextMenu: { enabled: false } }

    await setLocalConfig(next)

    expect(writtenKeys.some((key) => key.startsWith("local:config.backup."))).toBe(false)
    expect(memory.get(`local:${CONFIG_STORAGE_KEY}`)).toEqual(next)
  })

  it("serializes writes that start together, in the order they were asked for", async () => {
    memory.set(`local:${CONFIG_STORAGE_KEY}`, structuredClone(DEFAULT_CONFIG))
    const originalSetItem = storageMock.setItem.getMockImplementation()!
    let releaseFirst!: () => void
    const firstBlocked = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    const written: string[] = []
    let calls = 0
    storageMock.setItem.mockImplementation(async (key, value) => {
      calls++
      if (calls === 1) await firstBlocked
      written.push((value as { language: { targetCode: string } }).language.targetCode)
      writtenKeys.push(key)
      memory.set(key, value)
    })

    try {
      const withTarget = (targetCode: Config["language"]["targetCode"]): Config => ({
        ...structuredClone(DEFAULT_CONFIG),
        language: { ...DEFAULT_CONFIG.language, targetCode },
      })
      const first = setLocalConfig(withTarget("ja"))
      const second = setLocalConfig(withTarget("fr"))

      // The second write has not opened the stored document while the first is
      // still being written: that is what keeps it from overwriting it blind.
      await vi.waitFor(() => expect(calls).toBe(1))
      expect(written).toEqual([])

      releaseFirst()
      await Promise.all([first, second])

      expect(written).toEqual(["ja", "fr"])
      expect(
        (memory.get(`local:${CONFIG_STORAGE_KEY}`) as typeof DEFAULT_CONFIG).language.targetCode,
      ).toBe("fr")
    } finally {
      storageMock.setItem.mockImplementation(originalSetItem)
    }
  })

  it("saves an empty provider list as a legal user setting", async () => {
    memory.set(`local:${CONFIG_STORAGE_KEY}`, structuredClone(DEFAULT_CONFIG))
    const next = { ...structuredClone(DEFAULT_CONFIG), providersConfig: [] }

    await setLocalConfig(next)

    expect(memory.get(`local:${CONFIG_STORAGE_KEY}`)).toEqual(next)
  })
})

describe("write without a readable copy", () => {
  it("does not replace the document when the backup cannot be written", async () => {
    const stored = storedWithOneBrokenSection()
    memory.set(`local:${CONFIG_STORAGE_KEY}`, stored)
    storageMock.setItem.mockImplementationOnce(async () => {
      throw new Error("quota exceeded")
    })

    await expect(
      setLocalConfig({ ...structuredClone(DEFAULT_CONFIG), contextMenu: { enabled: false } }),
    ).rejects.toThrow("quota exceeded")
    expect(memory.get(`local:${CONFIG_STORAGE_KEY}`)).toEqual(stored)
    expect(memory.has(`local:${CONFIG_RECOVERY_NOTICE_KEY}`)).toBe(false)
  })
})
