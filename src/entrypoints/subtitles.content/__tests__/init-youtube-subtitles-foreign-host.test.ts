// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://example.com/shorts/abc123" }
import { afterEach, describe, expect, it, vi } from "vitest"
import { initYoutubeSubtitles } from "../init-youtube-subtitles"

const mocks = vi.hoisted(() => ({
  createAdapter: vi.fn<(...args: any[]) => any>(),
  mountSubtitlesUI: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("../platforms/youtube", () => ({
  createYoutubeSubtitlesAdapter: mocks.createAdapter,
}))

vi.mock("../platforms/youtube/config", () => ({
  getYoutubeConfig: () => ({
    mode: "shorts",
    embedded: true,
    supportsSidebar: false,
    selectors: { video: "video", playerContainer: "#shorts-player" },
    events: {},
  }),
}))

vi.mock("../platforms/youtube/caption-track-listener", () => ({
  createYoutubeCaptionTrackListener: vi.fn<(...args: any[]) => any>(),
}))
vi.mock("../platforms/youtube/shorts-active-reel-watcher", () => ({
  watchShortsActiveReel: vi.fn<(...args: any[]) => any>(),
}))
vi.mock("../renderer/mount-shorts-translate-button", () => ({
  createShortsTranslateButtonMount: vi.fn<(...args: any[]) => any>(),
}))
vi.mock("../renderer/mount-subtitles-sidebar", () => ({
  mountSubtitlesSidebar: vi.fn<(...args: any[]) => any>(),
  unmountSubtitlesSidebar: vi.fn<(...args: any[]) => any>(),
}))
vi.mock("../renderer/mount-subtitles-ui", () => ({
  mountSubtitlesUI: mocks.mountSubtitlesUI,
  unmountSubtitlesUI: vi.fn<(...args: any[]) => any>(),
}))
vi.mock("../bind-subtitles-toggle-shortcut", () => ({
  bindSubtitlesToggleShortcut: vi.fn<(...args: any[]) => any>(),
}))

describe("initYoutubeSubtitles on another site", () => {
  afterEach(() => {
    vi.clearAllMocks()
    document.body.replaceChildren()
  })

  it("starts nothing on a path that only looks like YouTube's", () => {
    // The loader now runs everywhere, so example.com/shorts/… must not start a YouTube session.
    document.body.innerHTML = "<div id='shorts-player'><video></video></div>"

    initYoutubeSubtitles({ onInvalidated: vi.fn<(...args: any[]) => any>() } as never)

    expect(mocks.createAdapter).not.toHaveBeenCalled()
    expect(mocks.mountSubtitlesUI).not.toHaveBeenCalled()
  })
})
