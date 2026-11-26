// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://x.com/home" }
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { initXcomSubtitles } from "../init-xcom-subtitles"

const mocks = vi.hoisted(() => ({
  primaryVideo: null as HTMLVideoElement | null,
  onPlayerChanged: () => {},
  ensureEntryPoint: vi.fn<(container: HTMLElement | null) => boolean>((container) => !!container),
  adapter: {
    initialize: vi.fn<() => Promise<void>>(async () => {}),
    notifyNavigation: vi.fn<() => void>(),
  },
}))

vi.mock("../platforms/xcom", () => ({ createXcomSubtitlesAdapter: () => mocks.adapter }))
vi.mock("../platforms/xcom/config", () => ({ getXcomConfig: () => ({}) }))
vi.mock("../platforms/xcom/dom", () => ({
  getCurrentPrimaryXcomStatusVideo: () => mocks.primaryVideo,
  getCurrentXcomVideoId: () => mocks.primaryVideo?.dataset.statusId ?? null,
  getXcomStatusVideoContainer: (video: HTMLVideoElement) => video.parentElement,
  isXcomCandidatePlayer: (container: HTMLElement | null) =>
    !!container?.isConnected && !container.closest("[aria-hidden='true']"),
}))
vi.mock("../platforms/xcom/overlay-entry", () => ({
  clearXcomOverlayEntryPoints: vi.fn<() => void>(),
  ensureXcomOverlayEntryPoint: mocks.ensureEntryPoint,
  mountXcomTranslateButton: vi.fn<() => void>(),
}))
vi.mock("../platforms/xcom/watch-player", () => ({
  watchXcomPlayer: (onChanged: () => void) => {
    mocks.onPlayerChanged = onChanged
    return () => {}
  },
}))
vi.mock("../renderer/mount-subtitles-ui", () => ({
  mountSubtitlesUI: vi.fn<() => Promise<void>>(async () => {}),
  unmountSubtitlesUI: vi.fn<() => void>(),
}))
vi.mock("../renderer/mount-subtitles-sidebar", () => ({
  mountSubtitlesSidebar: vi.fn<() => void>(),
}))
vi.mock("../bind-subtitles-toggle-shortcut", () => ({
  bindSubtitlesToggleShortcut: vi.fn<() => Promise<() => void>>(async () => () => {}),
}))

function addPlayer(statusId: string): { container: HTMLElement; video: HTMLVideoElement } {
  const container = document.createElement("div")
  const video = document.createElement("video")
  video.dataset.statusId = statusId
  container.append(video)
  document.body.append(container)
  return { container, video }
}

const invalidations: Array<() => void> = []

async function startOn(video: HTMLVideoElement) {
  mocks.primaryVideo = video
  initXcomSubtitles({ onInvalidated: (stop: () => void) => invalidations.push(stop) } as never)
  await vi.waitFor(() => expect(mocks.adapter.initialize).toHaveBeenCalled())
}

describe("initXcomSubtitles", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    for (const stop of invalidations.splice(0)) {
      stop()
    }
    document.body.replaceChildren()
  })

  it("moves to the player it shows once the last one leaves the page", async () => {
    const first = addPlayer("1")
    const second = addPlayer("2")
    await startOn(first.video)

    first.container.remove()
    mocks.primaryVideo = second.video
    mocks.onPlayerChanged()

    expect(mocks.ensureEntryPoint).toHaveBeenLastCalledWith(second.container)
    await vi.waitFor(() => expect(mocks.adapter.notifyNavigation).toHaveBeenCalledOnce())
  })

  it("moves to the player it shows once the media view hides the last one", async () => {
    const first = addPlayer("1")
    const second = addPlayer("2")
    await startOn(first.video)

    first.container.setAttribute("aria-hidden", "true")
    mocks.primaryVideo = second.video
    mocks.onPlayerChanged()

    expect(mocks.ensureEntryPoint).toHaveBeenLastCalledWith(second.container)
    await vi.waitFor(() => expect(mocks.adapter.notifyNavigation).toHaveBeenCalledOnce())
  })
})
