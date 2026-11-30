// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import type { LLMProviderConfig } from "@/types/config/provider"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider as JotaiProvider } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { toastManager, ToastProvider } from "@/components/ui/base-ui/toast"
import { configAtom } from "@/utils/atoms/config"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"

// Substitutions are kept so each row's delete button and each toast line stays
// distinguishable: the shared facade mock drops them, and every provider would
// answer to the same accessible name.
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

const configKey = `local:${CONFIG_STORAGE_KEY}`
const DELETED_NAME = "Shared"
const DELETE_NAMED = `optionsPage.providers.deleteNamed:${DELETED_NAME}`

const SHARED: LLMProviderConfig = {
  id: "shared",
  name: DELETED_NAME,
  enabled: true,
  provider: "openai-compatible",
  baseURL: "https://shared.example/v1",
  model: { model: "use-custom-model", isCustomModel: true, customModel: "shared-model" },
}

function configWith(overrides: Partial<Config> = {}): Config {
  return { ...structuredClone(DEFAULT_CONFIG), ...overrides }
}

/** The shared provider plus two features pointed at it. */
function withShared(): Config {
  const config = configWith()
  return {
    ...config,
    providersConfig: [...config.providersConfig, SHARED],
    pageTranslation: { ...config.pageTranslation, providerId: SHARED.id },
    inputTranslation: { ...config.inputTranslation, providerId: SHARED.id },
  }
}

function renderOptions(stored: Config) {
  memory.set(configKey, stored)
  const store = createStore()
  store.set(configAtom, stored)
  render(
    <JotaiProvider store={store}>
      <ToastProvider>
        <OptionsApp />
      </ToastProvider>
    </JotaiProvider>,
  )
  return store
}

function storedConfig(): Config {
  return memory.get(configKey) as Config
}

function nameInput(): HTMLInputElement {
  const input = screen
    .getAllByRole<HTMLInputElement>("textbox")
    .find((element) => element.value === DELETED_NAME)
  if (!input) {
    throw new Error("no name input for the shared provider")
  }
  return input
}

beforeEach(() => {
  memory.clear()
  vi.clearAllMocks()
})

afterEach(cleanup)

describe("deleting a provider", () => {
  it("asks first, then removes it and rebinds every feature that used it", async () => {
    const addToast = vi.spyOn(toastManager, "add")
    const store = renderOptions(withShared())

    fireEvent.click(screen.getByRole("button", { name: DELETE_NAMED }))
    expect(
      screen.getByText(`optionsPage.providers.deleteTitle:${DELETED_NAME}`),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "optionsPage.providers.delete" }))

    await waitFor(() =>
      expect(store.get(configAtom).providersConfig.map((provider) => provider.id)).not.toContain(
        SHARED.id,
      ),
    )
    const config = store.get(configAtom)
    expect(config.pageTranslation.providerId).toBe("openai-compatible-default")
    expect(config.inputTranslation.providerId).toBe("openai-compatible-default")
    // The untouched features keep their own provider.
    expect(config.videoSubtitles.providerId).toBe("openai-compatible-default")
    expect(storedConfig().providersConfig).toHaveLength(DEFAULT_CONFIG.providersConfig.length)
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "success",
        title: `optionsPage.providers.deleted:${DELETED_NAME}`,
        description: expect.stringContaining("optionsPage.providers.rebound"),
      }),
    )
    // Only the two rebound features are named, never the untouched ones.
    const description = addToast.mock.calls.at(-1)?.[0]?.description as string
    expect(description).toContain("options.apiProviders.featureProviders.features.pageTranslation")
    expect(description).toContain("options.apiProviders.featureProviders.features.inputTranslation")
    expect(description).not.toContain(
      "options.apiProviders.featureProviders.features.videoSubtitles",
    )
  })

  it("keeps the last provider's delete button disabled", () => {
    const only = configWith({ providersConfig: [DEFAULT_CONFIG.providersConfig[0]!] })
    renderOptions(only)

    expect(
      screen.getByRole("button", {
        name: `optionsPage.providers.deleteNamed:${DEFAULT_CONFIG.providersConfig[0]!.name}`,
      }),
    ).toBeDisabled()
  })

  it("refuses a deletion that would leave a feature without a provider", async () => {
    const addToast = vi.spyOn(toastManager, "add")
    const config = configWith({
      providersConfig: [SHARED, { ...DEFAULT_CONFIG.providersConfig[1]!, enabled: false }],
      pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: SHARED.id },
    })
    const store = renderOptions(config)

    fireEvent.click(screen.getByRole("button", { name: DELETE_NAMED }))

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        title: expect.stringContaining("optionsPage.providers.cannotDeleteMissing"),
      }),
    )
    expect(store.get(configAtom).providersConfig).toHaveLength(2)
    expect(storedConfig().providersConfig).toHaveLength(2)
  })
})

describe("renaming a provider", () => {
  it("writes the new name and leaves the id alone", async () => {
    const store = renderOptions(withShared())
    const input = nameInput()

    fireEvent.change(input, { target: { value: "Renamed" } })
    fireEvent.blur(input)

    await waitFor(() =>
      expect(
        store.get(configAtom).providersConfig.find((provider) => provider.id === SHARED.id)?.name,
      ).toBe("Renamed"),
    )
    expect(
      store.get(configAtom).providersConfig.find((provider) => provider.name === "Renamed")?.id,
    ).toBe(SHARED.id)
  })

  it("rejects an empty name before anything is written", async () => {
    const store = renderOptions(withShared())
    const input = nameInput()

    fireEvent.change(input, { target: { value: "   " } })
    fireEvent.blur(input)

    expect(await screen.findByText("optionsPage.providers.renameEmpty")).toBeInTheDocument()
    expect(
      store.get(configAtom).providersConfig.find((provider) => provider.id === SHARED.id)?.name,
    ).toBe(DELETED_NAME)
    expect(storageMock.setItem).not.toHaveBeenCalled()
  })
})
