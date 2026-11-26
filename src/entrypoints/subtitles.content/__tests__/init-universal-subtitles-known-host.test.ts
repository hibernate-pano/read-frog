// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }
import { describe, expect, it, vi } from "vitest"
import { initUniversalSubtitles } from "../init-universal-subtitles"

const mocks = vi.hoisted(() => ({
  createAdapter: vi.fn<() => unknown>(),
}))

vi.mock("../platforms/universal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../platforms/universal")>()
  return { ...actual, createUniversalSubtitlesAdapter: mocks.createAdapter }
})

describe("initUniversalSubtitles on a named platform's host", () => {
  it("leaves the page to that platform's own adapter, track or not", async () => {
    document.body.innerHTML = "<video><track kind='subtitles' src='en.vtt'></video>"

    initUniversalSubtitles({ onInvalidated: vi.fn<(stop: () => void) => void>() } as never)
    await Promise.resolve()

    expect(mocks.createAdapter).not.toHaveBeenCalled()
  })
})
