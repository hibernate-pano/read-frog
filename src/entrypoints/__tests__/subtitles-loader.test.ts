// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://blog.example/article" }
import { afterEach, describe, expect, it, vi } from "vitest"
import subtitlesLoader from "../subtitles-loader.content"

const mocks = vi.hoisted(() => ({
  runContentLoader: vi.fn<(parts: string[], options: unknown) => Promise<void>>(async () => {}),
}))

vi.mock("@/utils/content-runtime/loader", () => ({ runContentLoader: mocks.runContentLoader }))
vi.mock("@/utils/content-runtime/top-page-url", () => ({
  getTopPageUrl: async () => "https://blog.example/article",
}))

const invalidations: Array<() => void> = []

function createContext() {
  return {
    onInvalidated: (callback: () => void) => {
      invalidations.push(callback)
      return () => {}
    },
  } as never
}

async function runLoader() {
  await subtitlesLoader.main(createContext())
}

describe("subtitles loader on a page that is no named platform's", () => {
  afterEach(() => {
    for (const invalidate of invalidations.splice(0)) invalidate()
    vi.clearAllMocks()
    document.body.replaceChildren()
  })

  it("does not load the subtitles runtime while the page has no subtitle track", async () => {
    document.body.innerHTML = "<div id='player'><video src='clip.mp4'></video></div>"

    await runLoader()

    expect(mocks.runContentLoader).not.toHaveBeenCalled()
    // It arms the watcher for a player built after this ran.
    expect(invalidations).toHaveLength(1)
  })

  it("loads the subtitles runtime when the page already carries a subtitle track", async () => {
    document.body.innerHTML = "<video><track kind='captions' src='en.vtt'></video>"

    await runLoader()

    expect(mocks.runContentLoader).toHaveBeenCalledOnce()
    expect(mocks.runContentLoader).toHaveBeenCalledWith(["subtitles"], expect.anything())
    expect(invalidations).toHaveLength(0)
  })

  it("loads the subtitles runtime once a track shows up after the page loaded", async () => {
    await runLoader()
    expect(mocks.runContentLoader).not.toHaveBeenCalled()

    const video = document.createElement("video")
    document.body.append(video)
    const track = document.createElement("track")
    track.setAttribute("kind", "subtitles")
    video.append(track)
    track.dispatchEvent(new Event("load"))

    await vi.waitFor(() => expect(mocks.runContentLoader).toHaveBeenCalledOnce())
    expect(mocks.runContentLoader).toHaveBeenCalledWith(["subtitles"], expect.anything())

    // The watcher stopped on the first hit; a later signal does not load it twice.
    video.dispatchEvent(new Event("playing"))
    await Promise.resolve()
    expect(mocks.runContentLoader).toHaveBeenCalledOnce()
  })
})
