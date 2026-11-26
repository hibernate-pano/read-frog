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

// jsdom lays nothing out, so a test that needs a rendered box asks for one.
function giveBox(video: HTMLVideoElement) {
  vi.spyOn(video, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList)
}

function play(video: HTMLVideoElement) {
  Object.defineProperty(video, "paused", { configurable: true, value: false })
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

  it("prefers the video that is playing over an earlier one", () => {
    const first = addVideo('<track kind="subtitles" src="en.vtt">')
    giveBox(first)
    const playing = addVideo('<track kind="subtitles" src="en.vtt">')
    giveBox(playing)
    play(playing)

    expect(findTrackVideo(document)).toBe(playing)
  })

  it("does not let a playing video with no rendered box beat a visible paused one", () => {
    // A 0×0 autoplaying ad or preview must not win over the player the reader can see.
    const visible = addVideo('<track kind="subtitles" src="en.vtt">')
    giveBox(visible)
    const hiddenPlaying = addVideo('<track kind="subtitles" src="en.vtt">')
    play(hiddenPlaying)

    expect(findTrackVideo(document)).toBe(visible)
  })

  it("skips an earlier video with no rendered box for a later one with a box", () => {
    // A listing page can hold a 0×0 preview with its own track before the real player.
    addVideo('<track kind="subtitles" src="en.vtt">')
    const visible = addVideo('<track kind="subtitles" src="en.vtt">')
    giveBox(visible)

    expect(findTrackVideo(document)).toBe(visible)
  })

  it("still takes the only video with a track when nothing has a box yet", () => {
    const only = addVideo('<track kind="subtitles" src="en.vtt">')

    expect(findTrackVideo(document)).toBe(only)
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

  it("ignores a playing event from an audio element or a captionless video", () => {
    const onFound = vi.fn<() => void>()
    const stop = watchForTrack(document, onFound)

    const withTrack = addVideo('<track kind="subtitles" src="en.vtt">')
    const audio = document.createElement("audio")
    audio.innerHTML = '<track kind="subtitles" src="en.vtt">'
    document.body.append(audio)
    audio.dispatchEvent(new Event("playing"))

    const captionless = addVideo('<source src="clip.mp4">')
    captionless.dispatchEvent(new Event("playing"))

    // Neither event is about a video that carries subtitles, so neither starts a page-wide search.
    expect(onFound).not.toHaveBeenCalled()

    withTrack.dispatchEvent(new Event("playing"))
    stop()

    expect(onFound).toHaveBeenCalledOnce()
  })

  it("stops watching once stopped", () => {
    const onFound = vi.fn<() => void>()
    const stop = watchForTrack(document, onFound)
    stop()

    addVideo('<track kind="subtitles" src="subtitles.vtt">').dispatchEvent(new Event("playing"))

    expect(onFound).not.toHaveBeenCalled()
  })
})
