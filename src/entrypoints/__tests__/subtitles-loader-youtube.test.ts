// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }
import { afterEach, describe, expect, it, vi } from "vitest"
import subtitlesLoader from "../subtitles-loader.content"

const mocks = vi.hoisted(() => ({
  runContentLoader: vi.fn<(parts: string[], options: unknown) => Promise<void>>(async () => {}),
}))

vi.mock("@/utils/content-runtime/loader", () => ({ runContentLoader: mocks.runContentLoader }))
vi.mock("@/utils/content-runtime/top-page-url", () => ({
  getTopPageUrl: async () => "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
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

describe("subtitles loader on a named platform's host", () => {
  afterEach(() => {
    for (const invalidate of invalidations.splice(0)) invalidate()
    vi.clearAllMocks()
    document.body.replaceChildren()
  })

  it("loads the subtitles runtime without waiting for a track in the document", async () => {
    // YouTube builds its player after the content script runs; the loader must get in anyway.
    document.body.innerHTML = "<div id='movie_player'></div>"

    await subtitlesLoader.main(createContext())

    expect(mocks.runContentLoader).toHaveBeenCalledOnce()
    expect(mocks.runContentLoader).toHaveBeenCalledWith(["subtitles"], expect.anything())
    expect(invalidations).toHaveLength(0)
  })
})
