// The generic fallback's detection. The subtitles loader imports it on every page, so this file
// must stay free of imports and of page writes: a document without a <track> pays only for these
// reads.

const SUBTITLE_TRACK_KINDS = new Set(["subtitles", "captions"])

/** A <track> whose cues are text to translate; a missing kind means "subtitles". */
export function isSubtitleTrackElement(element: Element): boolean {
  if (element.tagName !== "TRACK") return false
  const kind = element.getAttribute("kind")
  return kind === null || SUBTITLE_TRACK_KINDS.has(kind.toLowerCase())
}

/**
 * The first video on the page that carries a subtitle track. The <track> element is what the
 * page declares; the browser turns it into the video's `textTracks`, which the fetcher reads
 * once subtitles start.
 */
export function findTrackVideo(doc: Document = document): HTMLVideoElement | null {
  for (const video of doc.querySelectorAll("video")) {
    for (const child of Array.from(video.children)) {
      if (isSubtitleTrackElement(child)) {
        return video
      }
    }
  }
  return null
}

/**
 * Runs `onFound` the first time a subtitle track is there, without polling: a track element
 * fires `load` for the file it fetched, and a video starts playing once the player that built
 * it is ready. A page that never gets a track costs two listeners and no work, and both go
 * away with the returned stop function or once the track is found.
 */
export function watchForTrack(doc: Document, onFound: () => void): () => void {
  let stopped = false

  const stop = () => {
    stopped = true
    doc.removeEventListener("load", onTrackLoad, true)
    doc.removeEventListener("playing", onPlay, true)
  }

  const check = () => {
    if (stopped || !findTrackVideo(doc)) return
    stop()
    onFound()
  }

  const onTrackLoad = (event: Event) => {
    if (event.target instanceof Element && isSubtitleTrackElement(event.target)) {
      check()
    }
  }

  const onPlay = () => check()

  doc.addEventListener("load", onTrackLoad, true)
  doc.addEventListener("playing", onPlay, true)

  return stop
}
