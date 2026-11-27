import type { Config } from "@/types/config/config"
import { createStore } from "jotai"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { configSchema } from "@/types/config/config"
import { readConfigBackup } from "@/utils/config/backup"
import { readConfigRecoveryNotice } from "@/utils/config/recovery"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import { writeConfigAtom } from "../config"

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

const configKey = `local:${CONFIG_STORAGE_KEY}`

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

describe("writeConfigAtom with an unreadable stored document", () => {
  it("backs the stored document up before the first settings write", async () => {
    const stored = storedWithOneBrokenSection()
    memory.set(configKey, stored)
    const store = createStore()

    await store.set(writeConfigAtom, (current) => ({
      floatingButton: { ...current.floatingButton, enabled: false },
    }))

    const backupKey = writtenKeys.find((key): key is `local:${string}` =>
      key.startsWith("local:config.backup."),
    )
    expect(backupKey).toBeDefined()
    expect(writtenKeys.indexOf(backupKey!)).toBeLessThan(writtenKeys.indexOf(configKey))
    await expect(readConfigBackup(backupKey!)).resolves.toEqual(
      expect.objectContaining({ config: stored }),
    )

    // The write keeps every readable section and only defaults the broken one.
    const written = memory.get(configKey) as Config
    expect(written.language.targetCode).toBe("ja")
    expect(written.contextMenu).toEqual(DEFAULT_CONFIG.contextMenu)
    expect(written.floatingButton.enabled).toBe(false)

    // And the reader is told, with the backup behind the notice's download.
    await expect(readConfigRecoveryNotice()).resolves.toEqual(
      expect.objectContaining({ resetSections: ["contextMenu"], backupKey }),
    )
  })

  it("does not write when the backup cannot be written", async () => {
    const stored = storedWithOneBrokenSection()
    memory.set(configKey, stored)
    storageMock.setItem.mockImplementationOnce(async () => {
      throw new Error("quota exceeded")
    })
    const store = createStore()

    await expect(
      store.set(writeConfigAtom, (current) => ({
        floatingButton: { ...current.floatingButton, enabled: false },
      })),
    ).rejects.toThrow("quota exceeded")

    expect(memory.get(configKey)).toEqual(stored)
    expect(writtenKeys).not.toContain(configKey)
  })

  it("writes a valid stored document without making a backup", async () => {
    memory.set(configKey, structuredClone(DEFAULT_CONFIG))
    const store = createStore()

    await store.set(writeConfigAtom, (current) => ({
      floatingButton: { ...current.floatingButton, enabled: false },
    }))

    expect(writtenKeys.some((key) => key.startsWith("local:config.backup."))).toBe(false)
    expect((memory.get(configKey) as Config).floatingButton.enabled).toBe(false)
    await expect(readConfigRecoveryNotice()).resolves.toBeNull()
  })
})

describe("writeConfigAtom with a provider enabled toggle", () => {
  it("writes only the provider's enabled flag and leaves every feature id alone", async () => {
    const before = structuredClone(DEFAULT_CONFIG)
    memory.set(configKey, structuredClone(before))
    const store = createStore()
    const toggledId = before.providersConfig[0]!.id

    // Exactly the update the ProviderRow switch performs.
    await store.set(writeConfigAtom, (current) => ({
      providersConfig: current.providersConfig.map((provider) =>
        provider.id === toggledId ? { ...provider, enabled: false } : provider,
      ),
    }))

    const written = memory.get(configKey) as Config
    const expected = configSchema.parse({
      ...before,
      providersConfig: before.providersConfig.map((provider) =>
        provider.id === toggledId ? { ...provider, enabled: false } : provider,
      ),
    })

    // Byte for byte: switching a provider off changes its row and nothing else.
    expect(JSON.stringify(written)).toBe(JSON.stringify(expected))

    // Spelled out, because these are the references a fallback would rewrite.
    expect(written.pageTranslation.providerId).toBe(before.pageTranslation.providerId)
    expect(written.videoSubtitles.providerId).toBe(before.videoSubtitles.providerId)
    expect(written.inputTranslation.providerId).toBe(before.inputTranslation.providerId)
    expect(written.selectionToolbar.features.translate.providerId).toBe(
      before.selectionToolbar.features.translate.providerId,
    )
    expect(written.languageDetection).toEqual(before.languageDetection)
  })
})
