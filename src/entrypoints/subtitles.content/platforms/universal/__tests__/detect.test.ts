// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { findTrackVideo, isSubtitleTrackElement, watchForTrack } from "../detect"

function addVideo(markup = ""): HTMLVideoElement {
  const video = document.createElement("video")
  video.innerHTML = markup
  document.body.append(video)
  return video
}

function addTrack(video: HTMLVideoElement, kind?: string): HTMLTrackElement {
  const track = document.createElement("track")
  if (kind !== undefined) {
    track.setAttribute("kind", kind)
  }
  video.append(track)
  return track
}

describe("isSubtitleTrackElement", () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it("counts the tracks that carry text to translate", () => {
    expect(isSubtitleTrackElement(addTrack(addVideo(), "subtitles"))).toBe(true)
    expect(isSubtitleTrackElement(addTrack(addVideo(), "captions"))).toBe(true)
    expect(isSubtitleTrackElement(addTrack(addVideo(), "CAPTIONS"))).toBe(true)
    // A <track> without a kind is a subtitles track.
    expect(isSubtitleTrackElement(addTrack(addVideo()))).toBe(true)
  })

  it("leaves the tracks that carry no dialogue alone", () => {
    expect(isSubtitleTrackElement(addTrack(addVideo(), "metadata"))).toBe(false)
    expect(isSubtitleTrackElement(addTrack(addVideo(), "descriptions"))).toBe(false)
    expect(isSubtitleTrackElement(addTrack(addVideo(), "chapters"))).toBe(false)
    expect(isSubtitleTrackElement(document.createElement("div"))).toBe(false)
  })
})

describe("findTrackVideo", () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it("finds nothing on a page with no video or no subtitle track", () => {
    expect(findTrackVideo(document)).toBeNull()

    addVideo('<source src="video.mp4">')
    expect(findTrackVideo(document)).toBeNull()

    addVideo('<track kind="metadata" src="chapters.vtt">')
    expect(findTrackVideo(document)).toBeNull()
  })

  it("finds the video that carries the subtitle track", () => {
    addVideo('<track kind="metadata" src="chapters.vtt">')
    const withCaptions = addVideo('<track kind="captions" src="captions.vtt">')

    expect(findTrackVideo(document)).toBe(withCaptions)
  })

  it("ignores a track element outside a video", () => {
    const stray = document.createElement("track")
    document.body.append(stray)

    expect(findTrackVideo(document)).toBeNull()
  })
})

describe("watchForTrack", () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it("fires once when a track element loads", () => {
    const onFound = vi.fn<() => void>()
    const stop = watchForTrack(document, onFound)

    const video = addVideo()
    const track = addTrack(video, "subtitles")
    track.dispatchEvent(new Event("load"))
    track.dispatchEvent(new Event("load"))
    stop()

    expect(onFound).toHaveBeenCalledOnce()
  })

  it("fires when a video with a track starts playing", () => {
    const onFound = vi.fn<() => void>()
    const stop = watchForTrack(document, onFound)

    const video = addVideo('<track kind="subtitles" src="subtitles.vtt">')
    video.dispatchEvent(new Event("playing"))
    stop()

    expect(onFound).toHaveBeenCalledOnce()
  })

  it("stays quiet while the page has no subtitle track", () => {
    const onFound = vi.fn<() => void>()
    const stop = watchForTrack(document, onFound)

    const video = addVideo('<track kind="metadata" src="chapters.vtt">')
    video.dispatchEvent(new Event("playing"))
    video.querySelector("track")!.dispatchEvent(new Event("load"))
    stop()

    expect(onFound).not.toHaveBeenCalled()
  })

  it("stops watching once stopped", () => {
    const onFound = vi.fn<() => void>()
    const stop = watchForTrack(document, onFound)
    stop()

    addVideo('<track kind="subtitles" src="subtitles.vtt">').dispatchEvent(new Event("playing"))

    expect(onFound).not.toHaveBeenCalled()
  })
})
