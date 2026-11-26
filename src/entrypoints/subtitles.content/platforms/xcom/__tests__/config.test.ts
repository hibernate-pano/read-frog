import { beforeEach, describe, expect, it, vi } from "vitest"
import { getXcomConfig } from "../config"

const REPLAY_POSTER =
  "https://prod-fastly-p.video.pscp.tv/Transcoding/v1/replay_thumbnail/pdxa/periscope-replays-public/eyJkIjowfQ/2"
const LIVE_POSTER =
  "https://prod-fastly-p.video.pscp.tv/Transcoding/v1/live_thumbnail/pdxa/eyJkIjowfQ"

const mocks = vi.hoisted(() => ({
  video: null as { duration: number; poster: string } | null,
}))

vi.mock("../dom", () => ({
  getCurrentXcomSubtitlesVideo: () => mocks.video,
  getCurrentXcomVideoUrl: () => "https://x.com/i/status/1724885031099367936",
  getCurrentXcomVideoId: () => null,
}))

describe("x platform config", () => {
  const { isLiveContent, liveContentMessage } = getXcomConfig()

  beforeEach(() => {
    mocks.video = { duration: 341.043, poster: REPLAY_POSTER }
  })

  it.each([
    {
      live: "without an end",
      video: { duration: Number.POSITIVE_INFINITY, poster: REPLAY_POSTER },
    },
    // As read on x.com: a broadcast still live had 47.354s, then 56.394s eight seconds later.
    { live: "with a live poster", video: { duration: 47.354, poster: LIVE_POSTER } },
  ])("treats a video $live as live", async ({ video }) => {
    mocks.video = video
    await expect(isLiveContent?.()).resolves.toBe(true)
  })

  it("tells a reader refused while a broadcast is live that its replay will work", () => {
    expect(liveContentMessage?.()).toBe("subtitles.errors.aiLiveStreamUnsupported")
  })

  it("treats a broadcast's replay, or no video, as not live", async () => {
    mocks.video = { duration: 2656.62, poster: REPLAY_POSTER }
    await expect(isLiveContent?.()).resolves.toBe(false)

    mocks.video = null
    await expect(isLiveContent?.()).resolves.toBe(false)
  })
})
