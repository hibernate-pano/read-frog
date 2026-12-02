// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { StateMessage } from "../state-message"

describe("StateMessage", () => {
  afterEach(cleanup)

  it("cuts a long error short at the player's edge, with the whole text on hover", () => {
    const message =
      "OpenAI: Incorrect API key provided: sk-proj-****1234. You can find your API key at https://platform.openai.com/account/api-keys."

    render(<StateMessage state="error" message={message} />)

    const text = screen.getByText(message)
    expect(text).toHaveClass("truncate")
    expect(text.closest("[title]")).toHaveAttribute("title", message)
  })

  it("shows a retry action beside an error that can be retried", () => {
    const retry = vi.fn<() => void>()
    render(
      <StateMessage state="error" message="subtitles.errors.trackFileNotLoaded" retry={retry} />,
    )

    expect(screen.getByText("subtitles.errors.trackFileNotLoaded")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "subtitles.state.retry" }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it("shows an empty or plain error without a retry action", () => {
    render(<StateMessage state="error" message="subtitles.errors.noSubtitlesFound" />)

    expect(screen.getByText("subtitles.errors.noSubtitlesFound")).toBeInTheDocument()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("never shows a loading label and an error at once", () => {
    const { rerender } = render(<StateMessage state="loading" />)
    expect(screen.getByText("subtitles.state.loading")).toBeInTheDocument()

    rerender(<StateMessage state="error" message="subtitles.errors.trackFileNotLoaded" />)
    expect(screen.queryByText("subtitles.state.loading")).toBeNull()
    expect(screen.getByText("subtitles.errors.trackFileNotLoaded")).toBeInTheDocument()
  })
})
