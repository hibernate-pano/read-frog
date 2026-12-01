// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import type { LLMProviderConfig } from "@/types/config/provider"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider as JotaiProvider } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { toastManager, ToastProvider } from "@/components/ui/base-ui/toast"
import { configAtom } from "@/utils/atoms/config"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import { buildTranslationSettingsRoute, TRANSLATION_SECTION_ID } from "@/utils/navigation"
import { isSiteEnabled } from "@/utils/site-control"
import { isSubtitlesOffOnHost } from "@/utils/subtitles/platform-host"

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

// Imported after the mocks so the whole page renders without the provider layer,
// the recovery notice or the message bus.
import { OptionsApp } from "../options-app"

const configKey = `local:${CONFIG_STORAGE_KEY}`

const DEEPSEEK: LLMProviderConfig = {
  id: "deepseek",
  name: "DeepSeek",
  enabled: true,
  provider: "openai-compatible",
  baseURL: "https://api.deepseek.com/v1",
  model: { model: "use-custom-model", isCustomModel: true, customModel: "deepseek-chat" },
}

function configWith(overrides: Partial<Config> = {}): Config {
  return { ...structuredClone(DEFAULT_CONFIG), ...overrides }
}

function withSecondProvider(): Config {
  const config = configWith()
  return { ...config, providersConfig: [...config.providersConfig, DEEPSEEK] }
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

beforeEach(() => {
  memory.clear()
  vi.clearAllMocks()
})

afterEach(cleanup)

describe("page translation switch", () => {
  it("turns page translation off in config and storage", async () => {
    const store = renderOptions(configWith())
    const toggle = screen.getByRole("checkbox", { name: "optionsPage.translation.enabled" })
    await waitFor(() => expect(toggle).toBeChecked())

    fireEvent.click(toggle)

    await waitFor(() => expect(store.get(configAtom).pageTranslation.enabled).toBe(false))
    expect(storedConfig().pageTranslation.enabled).toBe(false)
  })
})

describe("selection translation switches", () => {
  it("disables the translate action while the toolbar is off, and says why", () => {
    renderOptions(
      configWith({
        selectionToolbar: { ...DEFAULT_CONFIG.selectionToolbar, enabled: false },
      }),
    )

    expect(
      screen.getByRole("checkbox", { name: "optionsPage.otherFeatures.selection" }),
    ).not.toBeChecked()
    expect(
      screen.getByRole("checkbox", { name: "optionsPage.otherFeatures.selectionTranslate" }),
    ).toBeDisabled()
    expect(screen.getByText("optionsPage.otherFeatures.selectionOffHint")).toBeInTheDocument()
    // With the toolbar off its translate action cannot run, so its provider picker goes too.
    expect(
      screen.queryByRole("combobox", { name: "optionsPage.otherFeatures.selectionProvider" }),
    ).not.toBeInTheDocument()
  })

  it("writes the toolbar's own switch, not its action's", async () => {
    const store = renderOptions(configWith())

    fireEvent.click(screen.getByRole("checkbox", { name: "optionsPage.otherFeatures.selection" }))

    await waitFor(() => expect(store.get(configAtom).selectionToolbar.enabled).toBe(false))
    expect(store.get(configAtom).selectionToolbar.features.translate.enabled).toBe(true)
  })
})

describe("context menu switch", () => {
  it("turns the selection context menu off and back on in config and storage", async () => {
    const store = renderOptions(configWith())
    const toggle = screen.getByRole("checkbox", { name: "optionsPage.otherFeatures.contextMenu" })
    await waitFor(() => expect(toggle).toBeChecked())

    fireEvent.click(toggle)
    await waitFor(() => expect(store.get(configAtom).contextMenu.enabled).toBe(false))
    expect(storedConfig().contextMenu.enabled).toBe(false)

    fireEvent.click(screen.getByRole("checkbox", { name: "optionsPage.otherFeatures.contextMenu" }))
    await waitFor(() => expect(store.get(configAtom).contextMenu.enabled).toBe(true))
    expect(storedConfig().contextMenu.enabled).toBe(true)
  })
})

describe("site control", () => {
  it("switches mode and list together so isSiteEnabled follows the setting", async () => {
    renderOptions(configWith())
    const page = "https://example.com/article"
    // Blacklist, no entries: everything runs.
    expect(isSiteEnabled(page, storedConfig())).toBe(true)

    fireEvent.change(screen.getByRole("combobox", { name: "optionsPage.siteControl.mode" }), {
      target: { value: "whitelist" },
    })
    await waitFor(() => expect(storedConfig().siteControl.mode).toBe("whitelist"))
    // Whitelist, no entries: nothing runs.
    expect(isSiteEnabled(page, storedConfig())).toBe(false)

    const list = screen.getByRole("textbox", {
      name: "optionsPage.siteControl.whitelistPatterns",
    })
    fireEvent.change(list, { target: { value: "example.com" } })
    fireEvent.blur(list)
    await waitFor(() =>
      expect(storedConfig().siteControl.whitelistPatterns).toEqual(["example.com"]),
    )
    expect(isSiteEnabled(page, storedConfig())).toBe(true)
    expect(isSiteEnabled("https://other.test/", storedConfig())).toBe(false)
  })

  it("edits the list the current mode reads, leaving the other one alone", async () => {
    renderOptions(
      configWith({
        siteControl: {
          mode: "blacklist",
          blacklistPatterns: ["old.test"],
          whitelistPatterns: ["keep.test"],
        },
      }),
    )

    const list = screen.getByRole("textbox", {
      name: "optionsPage.siteControl.blacklistPatterns",
    })
    expect(list).toHaveValue("old.test")
    fireEvent.change(list, { target: { value: "old.test\nnew.test" } })
    fireEvent.blur(list)

    await waitFor(() =>
      expect(storedConfig().siteControl.blacklistPatterns).toEqual(["old.test", "new.test"]),
    )
    expect(storedConfig().siteControl.whitelistPatterns).toEqual(["keep.test"])
  })
})

describe("floating button and translation hub switches", () => {
  it("turn each feature off and back on in config and storage", async () => {
    const store = renderOptions(configWith())
    const floating = screen.getByRole("checkbox", {
      name: "optionsPage.otherFeatures.floatingButton",
    })
    const hub = screen.getByRole("checkbox", {
      name: "optionsPage.otherFeatures.translationHub",
    })
    await waitFor(() => expect(floating).toBeChecked())
    expect(hub).toBeChecked()

    fireEvent.click(floating)
    await waitFor(() => expect(storedConfig().floatingButton.enabled).toBe(false))
    fireEvent.click(hub)
    await waitFor(() => expect(storedConfig().translationHub.enabled).toBe(false))
    // Each switch writes its own feature, not the other one.
    expect(store.get(configAtom).translationHub.enabled).toBe(false)
    expect(storedConfig().floatingButton.enabled).toBe(false)

    fireEvent.click(
      screen.getByRole("checkbox", { name: "optionsPage.otherFeatures.floatingButton" }),
    )
    await waitFor(() => expect(storedConfig().floatingButton.enabled).toBe(true))
  })
})

describe("subtitles per platform", () => {
  it("turns subtitles off on one site and back on, leaving the others alone", async () => {
    renderOptions(configWith())
    const select = screen.getByRole("combobox", { name: "YouTube" })
    expect(select).toHaveValue("manual")
    expect(isSubtitlesOffOnHost(storedConfig().videoSubtitles, "www.youtube.com")).toBe(false)

    fireEvent.change(select, { target: { value: "off" } })
    await waitFor(() => expect(storedConfig().videoSubtitles.platforms.youtube).toBe("off"))
    // Off here is what the subtitles runtime reads before it injects: no sidebar.
    expect(isSubtitlesOffOnHost(storedConfig().videoSubtitles, "www.youtube.com")).toBe(true)
    expect(isSubtitlesOffOnHost(storedConfig().videoSubtitles, "www.netflix.com")).toBe(false)

    fireEvent.change(screen.getByRole("combobox", { name: "YouTube" }), {
      target: { value: "auto" },
    })
    await waitFor(() => expect(storedConfig().videoSubtitles.platforms.youtube).toBe("auto"))
    expect(isSubtitlesOffOnHost(storedConfig().videoSubtitles, "www.youtube.com")).toBe(false)
  })
})

describe("language detection", () => {
  it("switches to the model with a provider, and back to the built-in one", async () => {
    renderOptions(configWith())
    const select = screen.getByRole("combobox", {
      name: "optionsPage.translation.languageDetection",
    })
    expect(select).toHaveValue("basic")
    expect(
      screen.queryByRole("combobox", {
        name: "optionsPage.translation.languageDetectionProvider",
      }),
    ).not.toBeInTheDocument()

    fireEvent.change(select, { target: { value: "llm" } })
    await waitFor(() => expect(storedConfig().languageDetection.mode).toBe("llm"))
    // The model engine cannot run without one, so the switch picks it.
    expect(typeof storedConfig().languageDetection.providerId).toBe("string")
    expect(
      screen.getByRole("combobox", {
        name: "optionsPage.translation.languageDetectionProvider",
      }),
    ).toBeInTheDocument()

    fireEvent.change(
      screen.getByRole("combobox", { name: "optionsPage.translation.languageDetection" }),
      { target: { value: "basic" } },
    )
    await waitFor(() => expect(storedConfig().languageDetection.mode).toBe("basic"))
  })
})

describe("provider pickers", () => {
  it("lets selection and input translation choose their own provider", async () => {
    const store = renderOptions(withSecondProvider())

    const selection = screen.getByRole("combobox", {
      name: "optionsPage.otherFeatures.selectionProvider",
    })
    fireEvent.change(selection, { target: { value: "deepseek" } })
    await waitFor(() =>
      expect(store.get(configAtom).selectionToolbar.features.translate.providerId).toBe("deepseek"),
    )

    const input = screen.getByRole("combobox", { name: "optionsPage.otherFeatures.inputProvider" })
    fireEvent.change(input, { target: { value: "deepseek" } })
    await waitFor(() => expect(store.get(configAtom).inputTranslation.providerId).toBe("deepseek"))
  })

  it("names a switched-off provider instead of leaving the picker blank", () => {
    renderOptions(
      configWith({
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          providerId: "anthropic-default",
        },
      }),
    )

    expect(screen.getByRole("combobox", { name: "optionsPage.translation.provider" })).toHaveValue(
      "anthropic-default",
    )
    expect(screen.getByText("optionsPage.providers.selectedDisabled")).toBeInTheDocument()
    expect(
      screen.getAllByRole("option", { name: "optionsPage.providers.disabledName" }).length,
    ).toBeGreaterThan(0)
  })
})

describe("interface language", () => {
  it("writes the chosen UI language to config and storage", async () => {
    const store = renderOptions(configWith())
    const select = screen.getByRole("combobox", { name: "optionsPage.interface.language" })
    expect(select).toHaveValue("auto")

    fireEvent.change(select, { target: { value: "zh-CN" } })

    await waitFor(() => expect(store.get(configAtom).uiLanguage).toBe("zh-CN"))
    expect(storedConfig().uiLanguage).toBe("zh-CN")
  })
})

describe("language level", () => {
  it("writes each of the three levels and shows the stored one", async () => {
    const store = renderOptions(configWith())
    const select = screen.getByRole("combobox", { name: "optionsPage.translation.level" })
    expect(select).toHaveValue("intermediate")

    for (const level of ["beginner", "advanced", "intermediate"] as const) {
      fireEvent.change(select, { target: { value: level } })

      await waitFor(() => expect(store.get(configAtom).language.level).toBe(level))
      expect(storedConfig().language.level).toBe(level)
      expect(select).toHaveValue(level)
    }
  })
})

describe("save failures", () => {
  it("reports the failure and the rollback instead of snapping back silently", async () => {
    const addToast = vi.spyOn(toastManager, "add")
    const store = renderOptions(configWith())
    const toggle = screen.getByRole("checkbox", { name: "optionsPage.translation.enabled" })
    await waitFor(() => expect(toggle).toBeChecked())

    storageMock.setItem.mockRejectedValueOnce(new Error("quota exceeded"))
    fireEvent.click(toggle)

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "error",
          title: "optionsPage.saveFailed",
          description: "optionsPage.saveFailedHint",
        }),
      ),
    )
    // The optimistic value was rolled back to what storage holds.
    await waitFor(() => expect(store.get(configAtom).pageTranslation.enabled).toBe(true))
  })
})

describe("settings section routes", () => {
  it("renders the section the floating button's route names", () => {
    renderOptions(configWith())

    const section = document.getElementById(TRANSLATION_SECTION_ID)
    expect(section).not.toBeNull()
    // The route's `?section=` value is that same id.
    expect(buildTranslationSettingsRoute()).toContain(`section=${section!.id}`)
  })

  it("scrolls the route's section into view", async () => {
    const scrollIntoView = vi.fn<(options?: ScrollIntoViewOptions) => void>()
    const proto = Element.prototype as unknown as Record<string, unknown>
    const original = proto.scrollIntoView
    proto.scrollIntoView = scrollIntoView
    window.location.hash = `#${buildTranslationSettingsRoute()}`
    try {
      renderOptions(configWith())

      expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" })
    } finally {
      proto.scrollIntoView = original
      window.location.hash = ""
    }
  })
})
