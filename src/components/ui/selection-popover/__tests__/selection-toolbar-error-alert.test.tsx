// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { SelectionToolbarErrorAlert } from "../selection-toolbar-error-alert"

const { sendMessageMock } = vi.hoisted(() => ({
  sendMessageMock: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/message", () => ({
  sendMessage: (...args: unknown[]) => sendMessageMock(...args),
}))

describe("SelectionToolbarErrorAlert", () => {
  it("shows the failure's title and description", () => {
    render(
      <SelectionToolbarErrorAlert
        error={{ title: "Translation failed", description: "Incorrect API key provided" }}
      />,
    )

    expect(screen.getByText("Translation failed")).toBeInTheDocument()
    expect(screen.getByText("Incorrect API key provided")).toBeInTheDocument()
  })

  it("opens the action's page in a tab rather than navigating the content script", () => {
    render(
      <SelectionToolbarErrorAlert
        error={{
          title: "Translation failed",
          description: "No provider is enabled",
          action: { label: "Open settings", url: "chrome-extension://abc/options.html" },
        }}
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: "Open settings" }))

    expect(sendMessageMock).toHaveBeenCalledWith("openPage", {
      url: "chrome-extension://abc/options.html",
      active: true,
    })
  })

  it("renders no button for an error that offers no action", () => {
    render(
      <SelectionToolbarErrorAlert
        error={{ title: "Translation failed", description: "Incorrect API key provided" }}
      />,
    )

    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })
})
