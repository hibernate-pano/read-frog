import type { LLMProviderConfig } from "@/types/config/provider"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
// @vitest-environment jsdom
import { createStore, Provider as JotaiProvider } from "jotai"
import { afterEach, describe, expect, it, vi } from "vitest"
import { configAtom } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"

const { sendMessageMock } = vi.hoisted(() => ({
  sendMessageMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({})),
}))

vi.mock("@/utils/message", () => ({ sendMessage: sendMessageMock }))
vi.mock("#imports", () => ({
  storage: {
    getItem: async () => null,
    setItem: async () => {},
    removeItem: async () => {},
    getMeta: async () => undefined,
    setMeta: async () => {},
    watch: () => () => {},
  },
  browser: { runtime: { getURL: (path: string) => `chrome-extension://test${path}` } },
}))

import { PopupApp } from "../popup-app"

function renderPopup(config = DEFAULT_CONFIG) {
  const store = createStore()
  store.set(configAtom, config)
  render(
    <JotaiProvider store={store}>
      <PopupApp />
    </JotaiProvider>,
  )
  return store
}

function makeProvider(overrides: Partial<LLMProviderConfig> = {}): LLMProviderConfig {
  return {
    id: "openai-compatible-default",
    name: "OpenAI Compatible",
    enabled: true,
    provider: "openai-compatible",
    baseURL: "https://api.deepseek.com/v1",
    apiKey: "sk-test",
    model: { model: "gpt-4.1-mini", isCustomModel: true, customModel: "deepseek-chat" },
    ...overrides,
  } as LLMProviderConfig
}

afterEach(() => {
  cleanup()
  sendMessageMock.mockClear()
})

describe("popup with no provider", () => {
  it("says so and offers the way to the settings page", () => {
    renderPopup({ ...DEFAULT_CONFIG, providersConfig: [] })

    expect(screen.getByText("popupSetup.noProvider")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "popupSetup.openSettings" }))
    expect(sendMessageMock).toHaveBeenCalledWith("openOptionsPage", {})
  })

  it("keeps the setup wizard when a provider exists", () => {
    renderPopup({
      ...DEFAULT_CONFIG,
      providersConfig: [makeProvider({ apiKey: undefined })],
    })

    expect(screen.queryByText("popupSetup.noProvider")).not.toBeInTheDocument()
    expect(screen.getByText("popupSetup.stepEndpoint")).toBeInTheDocument()
  })
})

describe("W2-04 apiKey required for configured", () => {
  it("disables test and shows missing key when baseURL+model set but apiKey empty", () => {
    renderPopup({
      ...DEFAULT_CONFIG,
      providersConfig: [makeProvider({ apiKey: "" })],
    })

    expect(screen.getByText("popupSetup.keyMissing")).toBeInTheDocument()
    const testBtn = screen.getByRole("button", { name: "popupSetup.test" })
    expect(testBtn).toBeDisabled()
    // step 3 done indicator not satisfied - open settings disabled
    const openSettings = screen.getAllByRole("button", { name: "popupSetup.openSettings" }).at(-1)!
    expect(openSettings).toBeDisabled()
  })

  it("enables test and marks configured when apiKey filled", () => {
    renderPopup({
      ...DEFAULT_CONFIG,
      providersConfig: [makeProvider({ apiKey: "sk-filled" })],
    })

    expect(screen.queryByText("popupSetup.keyMissing")).not.toBeInTheDocument()
    const testBtn = screen.getByRole("button", { name: "popupSetup.test" })
    expect(testBtn).not.toBeDisabled()
    const openSettings = screen.getAllByRole("button", { name: "popupSetup.openSettings" }).at(-1)!
    expect(openSettings).not.toBeDisabled()
  })

  it("treats ollama preset as not needing api key", () => {
    renderPopup({
      ...DEFAULT_CONFIG,
      providersConfig: [
        makeProvider({
          id: "ollama",
          name: "Ollama (local)",
          provider: "ollama",
          baseURL: "http://localhost:11434/v1",
          apiKey: undefined,
          model: { model: "use-custom-model", isCustomModel: true, customModel: "gemma3:4b" },
        }),
      ],
    })

    expect(screen.queryByText("popupSetup.keyMissing")).not.toBeInTheDocument()
    expect(screen.getByText("popupSetup.keyOptionalHint")).toBeInTheDocument()
    const testBtn = screen.getByRole("button", { name: "popupSetup.test" })
    expect(testBtn).not.toBeDisabled()
  })

  it("treats a duplicated ollama preset (-N suffix) as not needing api key", () => {
    renderPopup({
      ...DEFAULT_CONFIG,
      providersConfig: [
        makeProvider({
          id: "ollama-2",
          name: "Ollama (local) 2",
          provider: "ollama",
          baseURL: "http://localhost:11435/v1",
          apiKey: undefined,
          model: { model: "use-custom-model", isCustomModel: true, customModel: "gemma3:4b" },
        }),
      ],
    })

    expect(screen.queryByText("popupSetup.keyMissing")).not.toBeInTheDocument()
    expect(screen.getByText("popupSetup.keyOptionalHint")).toBeInTheDocument()
    const testBtn = screen.getByRole("button", { name: "popupSetup.test" })
    expect(testBtn).not.toBeDisabled()
  })
})

describe("W2-05 disabled provider handling", () => {
  it("shows first enabled provider when first is disabled", () => {
    renderPopup({
      ...DEFAULT_CONFIG,
      providersConfig: [
        makeProvider({ id: "p1", name: "Provider 1", enabled: false }),
        makeProvider({ id: "p2", name: "Provider 2", enabled: true }),
      ],
    })

    expect(screen.getByText("Provider 2")).toBeInTheDocument()
    expect(screen.queryByText("popupSetup.providerDisabled")).not.toBeInTheDocument()
    expect(screen.queryByText("popupSetup.allProvidersDisabled")).not.toBeInTheDocument()
  })

  it("shows empty state when all providers disabled", () => {
    renderPopup({
      ...DEFAULT_CONFIG,
      providersConfig: [
        makeProvider({ id: "p1", name: "Provider 1", enabled: false }),
        makeProvider({ id: "p2", name: "Provider 2", enabled: false }),
      ],
    })

    expect(screen.getByText("popupSetup.allProvidersDisabled")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "popupSetup.test" })).not.toBeInTheDocument()
  })

  it("shows disabled hint for single disabled provider", () => {
    renderPopup({
      ...DEFAULT_CONFIG,
      providersConfig: [makeProvider({ id: "p1", enabled: false })],
    })

    expect(screen.getByText("popupSetup.providerDisabled")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "popupSetup.test" })).not.toBeInTheDocument()
  })

  it("keeps single enabled provider behavior (no active provider label)", () => {
    renderPopup({
      ...DEFAULT_CONFIG,
      providersConfig: [makeProvider({ id: "p1", name: "Solo" })],
    })

    expect(screen.queryByText("popupSetup.activeProvider")).not.toBeInTheDocument()
    expect(screen.getByText("popupSetup.stepEndpoint")).toBeInTheDocument()
  })
})

describe("W2-07 translation hub entry", () => {
  it("shows hub button and opens hub page", () => {
    renderPopup({
      ...DEFAULT_CONFIG,
      providersConfig: [makeProvider()],
    })

    const hubBtn = screen.getByRole("button", { name: /popupSetup\.openTranslationHub/ })
    fireEvent.click(hubBtn)
    expect(sendMessageMock).toHaveBeenCalledWith("openPage", {
      url: expect.stringContaining("/translation-hub.html"),
    })
  })
})
