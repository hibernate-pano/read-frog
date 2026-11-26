// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { initUniversalSubtitles } from "../init-universal-subtitles"
import {
  TRACK_PLAYER_ATTRIBUTE,
  TRACK_PLAYER_SELECTOR,
  TRACK_VIDEO_ATTRIBUTE,
  TRACK_VIDEO_SELECTOR,
} from "../platforms/universal/config"

const mocks = vi.hoisted(() => ({
  adapters: [] as Array<{ config: any; fetchers: any }>,
  initialize: vi.fn<() => Promise<void>>(async () => {}),
  destroy: vi.fn<() => void>(),
  mountSubtitlesUI: vi.fn<(options: any) => Promise<void>>(async () => {}),
  unmountSubtitlesUI: vi.fn<() => void>(),
  mountSubtitlesSidebar: vi.fn<(adapter: any) => void>(),
  unmountSubtitlesSidebar: vi.fn<() => void>(),
  mountTranslateButton: vi.fn<(adapter: any, container: HTMLElement) => void>(),
  removeTranslateButton: vi.fn<() => void>(),
  bindSubtitlesToggleShortcut: vi.fn<(adapter: any) => Promise<() => void>>(async () => () => {}),
}))

vi.mock("../universal-adapter", () => ({
  UniversalVideoAdapter: class {
    constructor(options: { config: any; fetchers: any }) {
      mocks.adapters.push(options)
    }

    initialize = mocks.initialize
    destroy = mocks.destroy
  },
}))
vi.mock("../renderer/mount-subtitles-ui", () => ({
  mountSubtitlesUI: mocks.mountSubtitlesUI,
  unmountSubtitlesUI: mocks.unmountSubtitlesUI,
}))
vi.mock("../renderer/mount-subtitles-sidebar", () => ({
  mountSubtitlesSidebar: mocks.mountSubtitlesSidebar,
  unmountSubtitlesSidebar: mocks.unmountSubtitlesSidebar,
}))
vi.mock("../platforms/universal/translate-button", () => ({
  mountUniversalTranslateButton: mocks.mountTranslateButton,
  removeUniversalTranslateButton: mocks.removeTranslateButton,
}))
vi.mock("../bind-subtitles-toggle-shortcut", () => ({
  bindSubtitlesToggleShortcut: mocks.bindSubtitlesToggleShortcut,
}))

function start() {
  initUniversalSubtitles({ onInvalidated: vi.fn<(stop: () => void) => void>() } as never)
}

describe("initUniversalSubtitles", () => {
  afterEach(() => {
    vi.clearAllMocks()
    mocks.adapters.length = 0
    document.body.replaceChildren()
  })

  it("takes no part in a page without a subtitle track", async () => {
    document.body.innerHTML = "<div id='player'><video src='clip.mp4'></video></div>"
    const before = document.body.innerHTML

    start()
    await Promise.resolve()

    expect(mocks.adapters).toHaveLength(0)
    expect(mocks.mountSubtitlesUI).not.toHaveBeenCalled()
    expect(mocks.mountTranslateButton).not.toHaveBeenCalled()
    expect(document.body.innerHTML).toBe(before)
    expect(document.querySelector(TRACK_VIDEO_SELECTOR)).toBeNull()
  })

  it("mounts subtitles on the box around a video with a subtitle track", async () => {
    document.body.innerHTML =
      "<div id='player'><video src='clip.mp4'><track kind='subtitles' src='en.vtt'></video></div>"

    start()
    await vi.waitFor(() => expect(mocks.mountSubtitlesUI).toHaveBeenCalledOnce())

    const player = document.getElementById("player")!
    const video = document.querySelector(TRACK_VIDEO_SELECTOR)!
    expect(video.getAttribute(TRACK_VIDEO_ATTRIBUTE)).toBe("true")
    expect(player.getAttribute(TRACK_PLAYER_ATTRIBUTE)).toBe("true")
    expect(document.querySelector(TRACK_PLAYER_SELECTOR)).toBe(player)

    const config = mocks.adapters[0]!.config
    expect(config.platform).toBe("generic")
    expect(config.selectors).toEqual({
      video: TRACK_VIDEO_SELECTOR,
      playerContainer: TRACK_PLAYER_SELECTOR,
    })
    expect(mocks.mountSubtitlesUI).toHaveBeenCalledWith(expect.objectContaining({ config }))
    expect(mocks.mountTranslateButton).toHaveBeenCalledWith(expect.anything(), player)
    expect(mocks.mountSubtitlesSidebar).toHaveBeenCalledOnce()
    expect(mocks.initialize).toHaveBeenCalledOnce()
  })

  it("gives a video alone in the page a box of its own", async () => {
    document.body.innerHTML = "<video src='clip.mp4'><track src='en.vtt'></video>"

    start()
    await vi.waitFor(() => expect(mocks.mountSubtitlesUI).toHaveBeenCalledOnce())

    const player = document.querySelector<HTMLElement>(TRACK_PLAYER_SELECTOR)!
    expect(player.tagName).toBe("DIV")
    expect(player.parentElement).toBe(document.body)
    expect(player.querySelector(TRACK_VIDEO_SELECTOR)).not.toBeNull()
  })

  it("binds the toggle shortcut to the adapter and its teardown to the context", async () => {
    document.body.innerHTML =
      "<div id='player'><video><track kind='captions' src='en.vtt'></video></div>"
    const onInvalidated = vi.fn<(stop: () => void) => void>()

    initUniversalSubtitles({ onInvalidated } as never)
    await vi.waitFor(() => expect(mocks.bindSubtitlesToggleShortcut).toHaveBeenCalledOnce())

    expect(mocks.bindSubtitlesToggleShortcut).toHaveBeenCalledWith(expect.anything())
    // The teardown is registered once for the page and once for the shortcut it bound.
    await vi.waitFor(() => expect(onInvalidated).toHaveBeenCalledTimes(2))
  })
})
