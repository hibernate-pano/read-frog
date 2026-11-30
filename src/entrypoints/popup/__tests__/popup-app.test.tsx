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
}

afterEach(cleanup)

describe("popup with no provider", () => {
  it("says so and offers the way to the settings page", () => {
    renderPopup({ ...DEFAULT_CONFIG, providersConfig: [] })

    expect(screen.getByText("popupSetup.noProvider")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "popupSetup.openSettings" }))
    expect(sendMessageMock).toHaveBeenCalledWith("openOptionsPage", {})
  })

  it("keeps the setup wizard when a provider exists", () => {
    renderPopup()

    expect(screen.queryByText("popupSetup.noProvider")).not.toBeInTheDocument()
    expect(screen.getByText("popupSetup.stepEndpoint")).toBeInTheDocument()
  })
})
