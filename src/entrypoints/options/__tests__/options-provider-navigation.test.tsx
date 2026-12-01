// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import { act, cleanup, render, screen, within } from "@testing-library/react"
import { createStore, Provider as JotaiProvider } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ToastProvider } from "@/components/ui/base-ui/toast"
import { configAtom } from "@/utils/atoms/config"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import { providerRowAnchorId } from "@/utils/navigation"

vi.mock("@/utils/i18n", () => ({
  i18n: {
    t: (key: string, substitutions?: readonly (string | number)[]) =>
      substitutions ? `${key}:${substitutions.join(",")}` : key,
  },
}))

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
      watch: vi.fn<() => () => void>(() => () => {}),
    },
  }
})

vi.mock("#imports", () => ({ storage: storageMock }))
vi.mock("wxt/utils/storage", () => ({ storage: storageMock }))
vi.mock("@/utils/message", () => ({
  sendMessage: vi.fn<(...args: unknown[]) => Promise<{ text: string }>>(async () => ({
    text: "ok",
  })),
}))
vi.mock("@/utils/providers/model-list", () => ({
  fetchProviderModels: vi.fn<() => Promise<string[]>>(async () => []),
}))
vi.mock("@/components/recovery/config-recovery-notice", () => ({
  ConfigRecoveryNotice: () => null,
}))

const repository = vi.hoisted(() => ({
  listGlossaries: vi.fn<() => Promise<unknown[]>>(async () => []),
  createGlossary: vi.fn<() => Promise<{ ok: boolean; id?: string }>>(async () => ({
    ok: true,
    id: "glossary-1",
  })),
  listGlossaryTerms: vi.fn<() => Promise<unknown[]>>(async () => []),
  saveGlossaryTerm: vi.fn<() => Promise<unknown>>(async () => ({ ok: true, id: "term-1" })),
  deleteGlossaryTerm: vi.fn<() => Promise<void>>(async () => {}),
  bumpGlossaryRevision: vi.fn<() => Promise<number>>(async () => 1),
  countGlossaryTerms: vi.fn<() => Promise<number>>(async () => 0),
  setGlossaryEnabled: vi.fn<(id: string, enabled: boolean) => Promise<void>>(async () => {}),
  updateGlossaryMeta: vi.fn<(id: string, meta: { name?: string }) => Promise<void>>(async () => {}),
  deleteGlossary: vi.fn<(id: string) => Promise<void>>(async () => {}),
}))

vi.mock("@/utils/glossary/repository", () => repository)

import { OptionsApp } from "../options-app"

const PROVIDER_ID = "openai-compatible-default"
const MISSING_PROVIDER_ID = "no-such-provider"
const KEY_LABEL = "optionsPage.providers.apiKey"

const configKey = `local:${CONFIG_STORAGE_KEY}`

function configWith(): Config {
  return structuredClone(DEFAULT_CONFIG)
}

function renderOptions() {
  const config = configWith()
  memory.set(configKey, config)
  const store = createStore()
  store.set(configAtom, config)
  render(
    <JotaiProvider store={store}>
      <ToastProvider>
        <OptionsApp />
      </ToastProvider>
    </JotaiProvider>,
  )
}

function keyInputOf(providerId: string): HTMLInputElement {
  const row = document.getElementById(providerRowAnchorId(providerId))
  if (!row) {
    throw new Error(`Missing provider row for ${providerId}`)
  }
  return within(row).getByLabelText(KEY_LABEL)
}

const scrollIntoView = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>()

beforeEach(() => {
  memory.clear()
  window.history.replaceState({}, "", "/")
  scrollIntoView.mockClear()
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    writable: true,
    value: scrollIntoView,
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("provider route", () => {
  it("scrolls the requested provider's row into view", () => {
    window.location.hash = `#/api-providers?section=provider-config&providerId=${PROVIDER_ID}&highlight=apiKey`

    renderOptions()

    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" })
    const scrolled = scrollIntoView.mock.instances[0] as HTMLElement
    expect(scrolled.id).toBe(providerRowAnchorId(PROVIDER_ID))
    expect(scrolled).toBe(document.getElementById(providerRowAnchorId(PROVIDER_ID)))
  })

  it("rings that provider's key field, then lets the ring go", () => {
    vi.useFakeTimers()
    window.location.hash = `#/api-providers?section=provider-config&providerId=${PROVIDER_ID}&highlight=apiKey`

    renderOptions()

    const keyInput = keyInputOf(PROVIDER_ID)
    expect(keyInput).toHaveClass("ring-2")
    expect(keyInput).toHaveClass("ring-primary")

    act(() => {
      vi.advanceTimersByTime(3000)
    })

    expect(keyInputOf(PROVIDER_ID)).not.toHaveClass("ring-2")
  })

  it("rings nothing when the route does not ask for the key field", () => {
    window.location.hash = `#/api-providers?section=provider-config&providerId=${PROVIDER_ID}`

    renderOptions()

    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(keyInputOf(PROVIDER_ID)).not.toHaveClass("ring-2")
  })

  it("neither scrolls nor rings for a provider the config does not have", () => {
    window.location.hash = `#/api-providers?section=provider-config&providerId=${MISSING_PROVIDER_ID}&highlight=apiKey`

    renderOptions()

    expect(scrollIntoView).not.toHaveBeenCalled()
    expect(document.getElementById(providerRowAnchorId(MISSING_PROVIDER_ID))).toBeNull()
    for (const input of screen.getAllByLabelText(KEY_LABEL)) {
      expect(input).not.toHaveClass("ring-2")
    }
  })
})

describe("section route without a provider", () => {
  it("scrolls the section as before and rings nothing", () => {
    window.location.hash = "#/?section=translation"

    renderOptions()

    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" })
    const scrolled = scrollIntoView.mock.instances[0] as HTMLElement
    expect(scrolled.id).toBe("translation")
    for (const input of screen.getAllByLabelText(KEY_LABEL)) {
      expect(input).not.toHaveClass("ring-2")
    }
  })

  it("scrolls the provider config section when the route names no provider", () => {
    window.location.hash = "#/api-providers?section=provider-config"

    renderOptions()

    const section = document.getElementById("provider-config")
    expect(section).not.toBeNull()
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" })
    expect(scrollIntoView.mock.instances[0]).toBe(section)
  })
})
