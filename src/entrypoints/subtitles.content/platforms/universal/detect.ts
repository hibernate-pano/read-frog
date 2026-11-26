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

/** Whether `video` carries a subtitle track of its own. */
function hasSubtitleTrack(video: HTMLVideoElement): boolean {
  for (const child of Array.from(video.children)) {
    if (isSubtitleTrackElement(child)) {
      return true
    }
  }
  return false
}

// jsdom, which the tests run in, lays nothing out and reports no box for any element.
function hasRenderedBox(video: HTMLVideoElement): boolean {
  return video.getClientRects().length > 0 || video.offsetWidth > 0 || video.offsetHeight > 0
}

function isPlaying(video: HTMLVideoElement): boolean {
  return !video.paused && !video.ended
}

/**
 * The video the fallback should take over: one that is playing with a rendered box, else the
 * first with a rendered box, else the first that carries a subtitle track. A listing page can
 * put a 0×0 preview with its own track before the real player, and taking the preview would
 * mount the UI in an invisible box while the player the reader is watching never gets subtitles;
 * an autoplaying ad or preview with no box is no better than a paused one.
 */
export function findTrackVideo(doc: Document = document): HTMLVideoElement | null {
  let firstVisible: HTMLVideoElement | null = null
  let firstWithTrack: HTMLVideoElement | null = null

  for (const video of doc.querySelectorAll("video")) {
    if (!hasSubtitleTrack(video)) continue
    if (isPlaying(video) && hasRenderedBox(video)) return video
    if (!firstVisible && hasRenderedBox(video)) firstVisible = video
    firstWithTrack ??= video
  }

  return firstVisible ?? firstWithTrack
}

/**
 * Runs `onFound` the first time a subtitle track is there, without polling: a track element
 * fires `load` for the file it fetched, and a video starts playing once the player that built
 * it is ready. A page that never gets a track costs two listeners and no work — the load
 * listener ignores every other resource, and the play listener only looks at the video that
 * fired, so an audio element or a captionless video never starts a page-wide search. Both go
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

  const onPlay = (event: Event) => {
    if (!(event.target instanceof HTMLVideoElement) || !hasSubtitleTrack(event.target)) {
      return
    }
    check()
  }

  doc.addEventListener("load", onTrackLoad, true)
  doc.addEventListener("playing", onPlay, true)

  return stop
}
