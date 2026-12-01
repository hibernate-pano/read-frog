// oxlint-disable typescript/unbound-method -- Storage methods are arrow-function mocks.

import type { Config } from "@/types/config/config"
import { createStore } from "jotai"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { configAtom } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import {
  exchangeLangCodesAtom,
  selectedProviderIdsAtom,
  sourceLangCodeAtom,
  targetLangCodeAtom,
} from "../atoms"

const { persisted, storageMock } = vi.hoisted(() => {
  const persistedValue = { value: {} as Config }
  return {
    persisted: persistedValue,
    storageMock: {
      getItem: vi.fn<() => Promise<unknown>>(async () => structuredClone(persistedValue.value)),
      setItem: vi.fn<(key: string, value: Config) => Promise<void>>(async (_key, value) => {
        persistedValue.value = structuredClone(value)
      }),
      removeItem: vi.fn<() => Promise<void>>(async () => {}),
      getMeta: vi.fn<() => Promise<undefined>>(async () => undefined),
      setMeta: vi.fn<() => Promise<void>>(async () => {}),
      watch: vi.fn<() => () => void>(() => () => {}),
    },
  }
})

// Every config write goes through the queue in the config storage module, which
// persists through the extension storage itself.
vi.mock("#imports", () => ({ storage: storageMock }))
vi.mock("wxt/utils/storage", () => ({ storage: storageMock }))

// `writeConfigAtom` reads through the config storage module so that it can back
// up a document that no longer parses. Point that read at the same persisted
// value the storage adapter writes to.
vi.mock("@/utils/config/storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/utils/config/storage")>()
  return {
    ...actual,
    readStoredConfig: vi.fn<
      () => Promise<{
        rawConfig: unknown
        config: Config
        isValid: boolean
        recovery: null
      }>
    >(async () => ({
      rawConfig: structuredClone(persisted.value),
      config: structuredClone(persisted.value),
      isValid: true,
      recovery: null,
    })),
  }
})

function openHub() {
  const store = createStore()
  store.set(configAtom, structuredClone(persisted.value))
  return store
}

describe("Translation Hub preferences", () => {
  beforeEach(() => {
    persisted.value = structuredClone(DEFAULT_CONFIG)
    storageMock.setItem.mockClear()
  })

  it("restores provider and language choices after reopening", async () => {
    const first = openHub()
    const providerId = first.get(selectedProviderIdsAtom)[0]!

    await first.set(selectedProviderIdsAtom, [providerId])
    await first.set(sourceLangCodeAtom, "es")
    await first.set(targetLangCodeAtom, "en")

    const reopened = openHub()
    expect(reopened.get(selectedProviderIdsAtom)).toEqual([providerId])
    expect(reopened.get(sourceLangCodeAtom)).toBe("es")
    expect(reopened.get(targetLangCodeAtom)).toBe("en")
    expect(persisted.value.language).toEqual(DEFAULT_CONFIG.language)
  })

  it("keeps an explicitly empty selection and filters unavailable providers", async () => {
    const first = openHub()
    await first.set(selectedProviderIdsAtom, [])
    expect(openHub().get(selectedProviderIdsAtom)).toEqual([])

    const enabledId = DEFAULT_CONFIG.providersConfig.find((provider) => provider.enabled)!.id

    await first.set(selectedProviderIdsAtom, ["removed-provider", enabledId])
    expect(openHub().get(selectedProviderIdsAtom)).toEqual([enabledId])

    await first.set(selectedProviderIdsAtom, [enabledId])
    persisted.value.providersConfig = persisted.value.providersConfig.map((provider) =>
      provider.id === enabledId ? { ...provider, enabled: false } : provider,
    )
    expect(openHub().get(selectedProviderIdsAtom)).toEqual([])
  })

  it("writes an auto-source language swap as one preference update", async () => {
    const store = openHub()
    store.set(configAtom, {
      ...store.get(configAtom),
      language: { ...DEFAULT_CONFIG.language, sourceCode: "auto", targetCode: "es" },
    })
    store.set(exchangeLangCodesAtom)

    expect(store.get(sourceLangCodeAtom)).toBe("es")
    expect(store.get(targetLangCodeAtom)).toBe("en")
    await vi.waitFor(() => expect(storageMock.setItem).toHaveBeenCalledTimes(1))
    expect(persisted.value.translationHub).toMatchObject({
      sourceCode: "es",
      targetCode: "en",
    })
  })
})
