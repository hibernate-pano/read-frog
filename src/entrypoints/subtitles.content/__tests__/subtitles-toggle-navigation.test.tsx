// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  subtitlesOffOnHostAtom,
  subtitlesSettingsPanelOpenAtom,
  subtitlesStore,
  subtitlesVisibleAtom,
} from "../atoms"
import { SubtitlesSettingsPanel } from "../ui/subtitles-settings-panel"
import { SubtitlesTranslateButton } from "../ui/subtitles-translate-button"
import { SubtitlesProviders } from "../ui/subtitles-ui-context"

const toggleSubtitlesManually = vi.fn<(enabled: boolean) => void>()

describe("subtitles toggle across navigation", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    )
    subtitlesStore.set(subtitlesVisibleAtom, true)
    subtitlesStore.set(subtitlesSettingsPanelOpenAtom, true)
    subtitlesStore.set(subtitlesOffOnHostAtom, false)
    toggleSubtitlesManually.mockClear()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("reflects the next video's off state after the hidden panel opens", () => {
    render(
      <SubtitlesProviders
        adapter={
          {
            embedded: false,
            supportsAiSubtitles: false,
            supportsSidebar: false,
            getControlsConfig: () => undefined,
            toggleSubtitlesManually,
          } as any
        }
      >
        <SubtitlesTranslateButton />
        <SubtitlesSettingsPanel />
      </SubtitlesProviders>,
    )

    const toggle = screen.getByRole("switch")
    expect(toggle).toHaveAttribute("data-checked")
    expect(screen.getByText("ON")).toBeInTheDocument()

    act(() => subtitlesStore.set(subtitlesSettingsPanelOpenAtom, false))
    act(() => subtitlesStore.set(subtitlesVisibleAtom, false))
    act(() => subtitlesStore.set(subtitlesSettingsPanelOpenAtom, true))

    expect(screen.getByRole("switch")).toHaveAttribute("data-unchecked")
    expect(screen.getByText("OFF")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("switch"))
    expect(toggleSubtitlesManually).toHaveBeenCalledWith(true)
  })

  it("takes the button away while the site is off and brings it back on restore", () => {
    render(
      <SubtitlesProviders
        adapter={
          {
            embedded: false,
            supportsAiSubtitles: false,
            supportsSidebar: false,
            getControlsConfig: () => undefined,
            toggleSubtitlesManually,
          } as any
        }
      >
        <SubtitlesTranslateButton />
      </SubtitlesProviders>,
    )

    const label = "Subtitle Translation Panel"
    expect(screen.getByRole("button", { name: label })).toBeInTheDocument()

    act(() => subtitlesStore.set(subtitlesOffOnHostAtom, true))
    expect(screen.queryByRole("button", { name: label })).toBeNull()

    act(() => subtitlesStore.set(subtitlesOffOnHostAtom, false))
    expect(screen.getByRole("button", { name: label })).toBeInTheDocument()
  })
})
