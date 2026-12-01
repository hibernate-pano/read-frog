// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider as JotaiProvider } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { configAtom } from "@/utils/atoms/config"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import { DEFAULT_GLOSSARY_CONFIG } from "@/utils/constants/glossary"
import { ALL_LANGUAGES } from "@/utils/glossary/target-language"

// The section's own words must be distinguishable, and the count in "N terms are
// stored" has to be visible to the assertion: the shared facade mock drops
// substitutions, so this file keeps them.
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

const repository = vi.hoisted(() => ({
  listGlossaries: vi.fn<() => Promise<unknown[]>>(),
  createGlossary: vi.fn<() => Promise<{ ok: boolean; id?: string }>>(),
  listGlossaryTerms: vi.fn<(id: string) => Promise<unknown[]>>(),
  saveGlossaryTerm: vi.fn<() => Promise<unknown>>(),
  deleteGlossaryTerm: vi.fn<() => Promise<void>>(),
  bumpGlossaryRevision: vi.fn<() => Promise<number>>(),
  countGlossaryTerms: vi.fn<() => Promise<number>>(),
  setGlossaryEnabled: vi.fn<(id: string, enabled: boolean) => Promise<void>>(),
  updateGlossaryMeta: vi.fn<(id: string, meta: { name?: string }) => Promise<void>>(),
  deleteGlossary: vi.fn<(id: string) => Promise<void>>(),
}))

vi.mock("@/utils/glossary/repository", () => repository)

// Imported after the mocks so the section renders without the provider layer,
// the recovery notice or the message bus.
import { GlossarySection } from "../options-app"

const configKey = `local:${CONFIG_STORAGE_KEY}`
const TOGGLE_LABEL = "optionsPage.glossary.enabled"
const TERMS_HINT = "optionsPage.glossary.disabledWithTerms"

function storedConfig(overrides: Partial<Config> = {}): Config {
  return { ...structuredClone(DEFAULT_CONFIG), ...overrides }
}

function renderSection(stored: Config) {
  memory.set(configKey, stored)
  const store = createStore()
  store.set(configAtom, stored)
  render(
    <JotaiProvider store={store}>
      <GlossarySection />
    </JotaiProvider>,
  )
  return store
}

function glossaryToggle() {
  return screen.getByRole("checkbox", { name: TOGGLE_LABEL })
}

beforeEach(() => {
  memory.clear()
  vi.clearAllMocks()
  repository.listGlossaries.mockResolvedValue([
    { id: "glossary-1", name: "Default", enabled: true },
  ])
  repository.listGlossaryTerms.mockResolvedValue([])
  repository.countGlossaryTerms.mockResolvedValue(0)
  repository.setGlossaryEnabled.mockResolvedValue(undefined)
  repository.updateGlossaryMeta.mockResolvedValue(undefined)
  repository.deleteGlossary.mockResolvedValue(undefined)
})

afterEach(cleanup)

describe("glossary settings", () => {
  it("keeps the glossary on by default", () => {
    // The default is a product decision, not this UI's: assert it so the switch
    // cannot quietly become opt-in when someone touches the constants.
    expect(DEFAULT_GLOSSARY_CONFIG.enabled).toBe(true)
  })

  it("turns the glossary off in config and in storage", async () => {
    const store = renderSection(storedConfig())
    await waitFor(() => expect(glossaryToggle()).toBeChecked())

    fireEvent.click(glossaryToggle())

    await waitFor(() => expect(store.get(configAtom).glossary.enabled).toBe(false))
    const persisted = memory.get(configKey) as Config
    expect(persisted.glossary.enabled).toBe(false)
  })

  it("says how many terms stay stored while the glossary is off", async () => {
    repository.countGlossaryTerms.mockResolvedValue(2)
    renderSection(storedConfig({ glossary: { enabled: false } }))

    expect(await screen.findByText(`${TERMS_HINT}:2`)).toBeInTheDocument()
    expect(glossaryToggle()).not.toBeChecked()
  })

  it("does not warn when the glossary is off with no terms stored", async () => {
    renderSection(storedConfig({ glossary: { enabled: false } }))

    // Let the (empty) term list settle; there is nothing to warn about.
    await waitFor(() => expect(repository.listGlossaryTerms).toHaveBeenCalled())
    expect(screen.queryByText(new RegExp(`^${TERMS_HINT}`))).not.toBeInTheDocument()
  })
})

describe("several glossaries", () => {
  beforeEach(() => {
    repository.listGlossaries.mockResolvedValue([
      { id: "g1", name: "Work", enabled: true },
      { id: "g2", name: "Study", enabled: true },
    ])
  })

  it("switches, renames and deletes the second one, not only the first", async () => {
    renderSection(storedConfig())

    const secondSwitch = await screen.findByRole("checkbox", {
      name: "optionsPage.glossary.enabledFor:Study",
    })
    fireEvent.click(secondSwitch)
    await waitFor(() => expect(repository.setGlossaryEnabled).toHaveBeenCalledWith("g2", false))

    const nameFields = screen.getAllByLabelText("optionsPage.glossary.namePlaceholder")
    expect(nameFields).toHaveLength(2)
    fireEvent.change(nameFields[1]!, { target: { value: "Physics" } })
    fireEvent.blur(nameFields[1]!)
    await waitFor(() =>
      expect(repository.updateGlossaryMeta).toHaveBeenCalledWith("g2", { name: "Physics" }),
    )

    fireEvent.click(screen.getByRole("button", { name: "optionsPage.glossary.deleteFor:Physics" }))
    await waitFor(() => expect(repository.deleteGlossary).toHaveBeenCalledWith("g2"))
  })

  it("shows the selected glossary's terms, not the first one's", async () => {
    repository.listGlossaryTerms.mockImplementation(async (id: string) =>
      id === "g2"
        ? [{ id: "t2", source: "force", target: "力" }]
        : [{ id: "t1", source: "ship", target: "船" }],
    )
    renderSection(storedConfig())

    // The first glossary's terms are shown to begin with.
    expect(await screen.findByText("ship")).toBeInTheDocument()
    expect(screen.queryByText("force")).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "optionsPage.glossary.editFor:Study" }))
    expect(await screen.findByText("force")).toBeInTheDocument()
    expect(screen.queryByText("ship")).not.toBeInTheDocument()
  })

  it("creates a glossary from the name field", async () => {
    repository.createGlossary.mockResolvedValue({ ok: true, id: "g3" })
    renderSection(storedConfig())
    await screen.findByRole("checkbox", { name: "optionsPage.glossary.enabledFor:Work" })

    fireEvent.change(screen.getByLabelText("optionsPage.glossary.newName"), {
      target: { value: "Physics" },
    })
    fireEvent.click(screen.getByRole("button", { name: "optionsPage.glossary.create" }))
    await waitFor(() => expect(repository.createGlossary).toHaveBeenCalledWith("Physics"))
  })
})

describe("a term's default target language", () => {
  function typeTerm(source: string, target: string) {
    fireEvent.change(screen.getByPlaceholderText("optionsPage.glossary.source"), {
      target: { value: source },
    })
    fireEvent.change(screen.getByPlaceholderText("optionsPage.glossary.target"), {
      target: { value: target },
    })
    fireEvent.click(screen.getByRole("button", { name: "optionsPage.glossary.add" }))
  }

  it("files a term with no wording under every language", async () => {
    renderSection(storedConfig({ language: { ...DEFAULT_CONFIG.language, targetCode: "ja" } }))
    await screen.findByPlaceholderText("optionsPage.glossary.source")

    typeTerm("围棋", "")

    await waitFor(() =>
      expect(repository.saveGlossaryTerm).toHaveBeenCalledWith(
        "glossary-1",
        expect.objectContaining({ targetLang: ALL_LANGUAGES }),
      ),
    )
  })

  it("keeps a wording under the page's target language", async () => {
    renderSection(storedConfig({ language: { ...DEFAULT_CONFIG.language, targetCode: "ja" } }))
    await screen.findByPlaceholderText("optionsPage.glossary.source")

    typeTerm("围棋", "囲碁")

    await waitFor(() =>
      expect(repository.saveGlossaryTerm).toHaveBeenCalledWith(
        "glossary-1",
        expect.objectContaining({ targetLang: "ja" }),
      ),
    )
  })
})
