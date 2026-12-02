// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import type { SubtitlesPlatformMode } from "@/types/config/subtitles"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import { subtitlesOffOnHostAtom, subtitlesStore, subtitlesVisibleAtom } from "../atoms"
import { SubtitlesTranslateButton } from "../ui/subtitles-translate-button"
import { SubtitlesProviders } from "../ui/subtitles-ui-context"
import { watchSiteOffOnHost } from "../watch-site-off"

const LABEL = "Subtitle Translation Panel"
const HOST = "example.com"

function configWithGenericMode(mode: SubtitlesPlatformMode): Config {
  return {
    ...DEFAULT_CONFIG,
    videoSubtitles: {
      ...DEFAULT_CONFIG.videoSubtitles,
      platforms: { ...DEFAULT_CONFIG.videoSubtitles.platforms, generic: mode },
    },
  }
}

function renderButton() {
  render(
    <SubtitlesProviders
      adapter={
        {
          platform: "generic",
          embedded: false,
          supportsAiSubtitles: false,
          supportsSidebar: false,
          getControlsConfig: () => undefined,
          toggleSubtitlesManually: vi.fn<(enabled: boolean) => void>(),
        } as any
      }
    >
      <SubtitlesTranslateButton />
    </SubtitlesProviders>,
  )
}

async function writeMode(mode: SubtitlesPlatformMode) {
  await act(() =>
    fakeBrowser.storage.local.set({ [CONFIG_STORAGE_KEY]: configWithGenericMode(mode) }),
  )
}

describe("watching this site's on/off mode", () => {
  let unwatch: (() => void) | undefined

  beforeEach(() => {
    fakeBrowser.reset()
    subtitlesStore.set(subtitlesOffOnHostAtom, false)
    subtitlesStore.set(subtitlesVisibleAtom, true)
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    )
  })

  afterEach(() => {
    unwatch?.()
    unwatch = undefined
    cleanup()
    vi.unstubAllGlobals()
  })

  it("takes the button away when storage turns the site off, and restores it to auto", async () => {
    await fakeBrowser.storage.local.set({
      [CONFIG_STORAGE_KEY]: configWithGenericMode("manual"),
    })
    unwatch = watchSiteOffOnHost(HOST)
    renderButton()
    expect(screen.getByRole("button", { name: LABEL })).toBeInTheDocument()

    // The options page writes "off" in another tab; no reload here.
    await writeMode("off")
    await waitFor(() => expect(screen.queryByRole("button", { name: LABEL })).toBeNull())
    expect(subtitlesStore.get(subtitlesVisibleAtom)).toBe(false)

    // The panel's restore action writes "auto".
    await writeMode("auto")
    await waitFor(() => expect(screen.getByRole("button", { name: LABEL })).toBeInTheDocument())
    expect(subtitlesStore.get(subtitlesOffOnHostAtom)).toBe(false)
  })

  it("brings the button back when the site returns to manual", async () => {
    await fakeBrowser.storage.local.set({
      [CONFIG_STORAGE_KEY]: configWithGenericMode("manual"),
    })
    unwatch = watchSiteOffOnHost(HOST)
    renderButton()

    await writeMode("off")
    await waitFor(() => expect(screen.queryByRole("button", { name: LABEL })).toBeNull())

    await writeMode("manual")
    await waitFor(() => expect(screen.getByRole("button", { name: LABEL })).toBeInTheDocument())
  })
})
