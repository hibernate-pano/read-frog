import type { SubtitlesFetcher } from "../types"
import type { SubtitlesFragment } from "@/utils/subtitles/types"
import {
  TEXT_TRACK_CUE_POLL_INTERVAL_MS,
  TEXT_TRACK_CUE_WAIT_TIMEOUT_MS,
  TEXT_TRACK_NATIVE_REHIDE_DELAY_MS,
} from "@/utils/constants/subtitles"
import { pollUntil } from "@/utils/poll"
import { sleep } from "@/utils/sleep"
import {
  NoSubtitlesError,
  TrackFileNotLoadedError,
  VideoNotFoundError,
} from "@/utils/subtitles/errors"
import { alignToVideo, cuesToFragments } from "./cues"

interface TextTrackFetcherOptions {
  resolveVideo: () => HTMLVideoElement | null
  getVideoId: () => string | null
  isSourceTrack?: (track: TextTrack) => boolean
  // A track that may count from a broadcast hour; only these are moved back onto the video.
  isBroadcastTimed?: (track: TextTrack) => boolean
}

const SUBTITLE_KINDS = new Set<TextTrackKind>(["subtitles", "captions"])

// HTMLTrackElement.readyState: NONE = 0, LOADING = 1, LOADED = 2, ERROR = 3.
const TEXT_TRACK_ELEMENT_LOADED = 2
const TEXT_TRACK_ELEMENT_ERROR = 3

export class TextTrackFetcher implements SubtitlesFetcher {
  private subtitles: SubtitlesFragment[] = []
  private sourceLanguage = ""
  private cachedTrackHash: string | null = null
  private playerModes = new Map<TextTrack, TextTrackMode>()
  private rehideTimer: ReturnType<typeof setTimeout> | null = null
  private watchedTracks: TextTrackList | null = null
  // Only we set "hidden", so any other mode is what the player now wants restored.
  private readonly rehideOnTrackChange = () => {
    for (const track of Array.from(this.watchedTracks ?? [])) {
      if (track.mode !== "hidden") {
        this.playerModes.set(track, track.mode)
      }
    }
    this.hideShowingTracks()
  }

  constructor(private options: TextTrackFetcherOptions) {}

  async fetch(): Promise<SubtitlesFragment[]> {
    const video = this.options.resolveVideo()
    if (!video) {
      throw new VideoNotFoundError()
    }

    const track = this.selectTrack(video)
    if (!track) {
      throw new NoSubtitlesError()
    }

    const trackHash = this.buildTrackHash(track)
    if (this.subtitles.length > 0 && this.cachedTrackHash === trackHash) {
      return this.subtitles
    }

    this.ensureLoading(track)
    const raw = cuesToFragments(await this.waitForCues(video, track))
    const fragments = this.options.isBroadcastTimed?.(track)
      ? alignToVideo(raw, await this.waitForDuration(video))
      : raw
    if (fragments.length === 0) {
      throw new NoSubtitlesError()
    }

    this.subtitles = fragments
    this.sourceLanguage = track.language
    this.cachedTrackHash = trackHash

    return fragments
  }

  getSourceLanguage(): string {
    return this.sourceLanguage
  }

  // A track can be there and never get a cue, so checking loads the cues and `fetch` reuses them.
  // A missing video is not a captionless one, so that error goes to the caller.
  async hasAvailableSubtitles(): Promise<boolean> {
    // The reader can pick another track while the cues load; the answer is for the one picked.
    for (;;) {
      const picked = this.pickedTrackHash()
      const found = await this.fetch().then(
        () => true,
        (error: unknown) => {
          if (error instanceof NoSubtitlesError) return false
          throw error
        },
      )
      if (this.pickedTrackHash() === picked) return found
    }
  }

  async shouldUseSameTrack(): Promise<boolean> {
    return (
      this.subtitles.length > 0 &&
      !!this.cachedTrackHash &&
      this.pickedTrackHash() === this.cachedTrackHash
    )
  }

  hideNativeSubtitles(): void {
    this.hideShowingTracks()
    this.clearRehideTimer()
    this.rehideTimer = setTimeout(() => {
      this.rehideTimer = null
      this.hideShowingTracks()
    }, TEXT_TRACK_NATIVE_REHIDE_DELAY_MS)
    this.watchTrackChanges()
  }

  showNativeSubtitles(): void {
    // Before restoring, or putting a track back to "showing" re-triggers the watcher.
    this.unwatchTrackChanges()
    this.clearRehideTimer()
    for (const [track, mode] of this.playerModes) {
      // A track the player moved off our "hidden" already has the mode it wants.
      if (track.mode === "hidden") {
        track.mode = mode
      }
    }
    this.playerModes.clear()
  }

  cleanup(): void {
    this.showNativeSubtitles()
    this.subtitles = []
    this.sourceLanguage = ""
    this.cachedTrackHash = null
  }

  private buildTrackHash(track: TextTrack): string {
    return [this.options.getVideoId() ?? "", track.language, track.label, track.kind].join(":")
  }

  private pickedTrackHash(): string | null {
    const video = this.options.resolveVideo()
    const track = video ? this.selectTrack(video) : null
    return track ? this.buildTrackHash(track) : null
  }

  private selectTrack(video: HTMLVideoElement): TextTrack | null {
    const { isSourceTrack } = this.options
    const candidates = Array.from(video.textTracks).filter(
      (track) => SUBTITLE_KINDS.has(track.kind) && (!isSourceTrack || isSourceTrack(track)),
    )
    return (
      // A track the player shows is still its pick once we hide it under our overlay.
      candidates.find((track) => (this.playerModes.get(track) ?? track.mode) === "showing") ??
      candidates.find((track) => track.kind === "subtitles") ??
      candidates[0] ??
      null
    )
  }

  private setMode(track: TextTrack, mode: TextTrackMode): void {
    // Only a mode other than our "hidden" changes here, so it is the player's latest choice.
    this.playerModes.set(track, track.mode)
    track.mode = mode
  }

  private ensureLoading(track: TextTrack): void {
    if (track.mode === "disabled") {
      this.setMode(track, "hidden")
    }
  }

  private hideShowingTracks(): void {
    const video = this.options.resolveVideo()
    if (!video) {
      return
    }

    for (const track of Array.from(video.textTracks)) {
      if (track.mode === "showing") {
        this.setMode(track, "hidden")
      }
    }
  }

  // The player can reveal captions long after we hid them, so stay subscribed.
  private watchTrackChanges(): void {
    const tracks = this.options.resolveVideo()?.textTracks ?? null
    if (!tracks || tracks === this.watchedTracks) {
      return
    }

    this.unwatchTrackChanges()
    this.watchedTracks = tracks
    tracks.addEventListener("addtrack", this.rehideOnTrackChange)
    tracks.addEventListener("change", this.rehideOnTrackChange)
  }

  private unwatchTrackChanges(): void {
    this.watchedTracks?.removeEventListener("addtrack", this.rehideOnTrackChange)
    this.watchedTracks?.removeEventListener("change", this.rehideOnTrackChange)
    this.watchedTracks = null
  }

  private clearRehideTimer(): void {
    if (this.rehideTimer !== null) {
      clearTimeout(this.rehideTimer)
      this.rehideTimer = null
    }
  }

  private async waitForCues(video: HTMLVideoElement, track: TextTrack): Promise<TextTrackCueList> {
    // A caption file that failed to load never gets a cue; waiting out the timeout
    // would leave the player saying it is still loading. The track element tells us
    // as soon as the file is missing, and also when it loaded a file with no cues.
    const element = this.trackElement(video, track)
    const deadline = Date.now() + TEXT_TRACK_CUE_WAIT_TIMEOUT_MS

    while (true) {
      if (element?.readyState === TEXT_TRACK_ELEMENT_ERROR) {
        throw new TrackFileNotLoadedError()
      }
      if (track.cues?.length) {
        return track.cues
      }
      if (element?.readyState === TEXT_TRACK_ELEMENT_LOADED) {
        throw new NoSubtitlesError()
      }
      if (Date.now() >= deadline) {
        throw new NoSubtitlesError()
      }
      await sleep(TEXT_TRACK_CUE_POLL_INTERVAL_MS)
    }
  }

  /**
   * The element that declared `track`. The textTracks list keeps track elements'
   * tracks in document order, so the index is the same in both lists; a track the
   * site built in script has no element and stays a wait for cues.
   */
  private trackElement(video: HTMLVideoElement, track: TextTrack): HTMLTrackElement | null {
    if (typeof video.querySelectorAll !== "function") return null

    const index = Array.from(video.textTracks).indexOf(track)
    if (index < 0) return null
    return video.querySelectorAll("track").item(index)
  }

  // Cues can land before the video's length is known (NaN before metadata, Infinity until a
  // streamed source sets it), and the fragments are cached once aligned. A live video never gets
  // a length, so it waits out the timeout and keeps its times.
  private async waitForDuration(video: HTMLVideoElement): Promise<number> {
    const duration = await pollUntil(
      () => (Number.isFinite(video.duration) ? video.duration : null),
      {
        timeoutMs: TEXT_TRACK_CUE_WAIT_TIMEOUT_MS,
        intervalMs: TEXT_TRACK_CUE_POLL_INTERVAL_MS,
      },
    )
    return duration ?? Number.NaN
  }
}
