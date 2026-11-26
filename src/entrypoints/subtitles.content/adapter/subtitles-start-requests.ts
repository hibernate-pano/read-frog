import type { AdapterContext } from "./adapter-context"
import type { SubtitlesSwitch } from "./subtitles-switch"
import type { SubtitlesPlatform } from "@/types/config/subtitles"
import { getLocalConfig } from "@/utils/config/storage"
import { isFeatureOn } from "@/utils/features"
import { subtitlesSidebarOpenAtom, subtitlesStore } from "../atoms"

type SubtitlesToggleSource = "manual" | "auto" | "shortcut"

/**
 * Sites where most videos have no captions: auto-start on one of those leaves
 * no loading pill or error behind, and the toggle falls back to off.
 */
const QUIET_AUTO_START_PLATFORMS: ReadonlySet<SubtitlesPlatform> = new Set(["xcom", "bilibili"])

type SubtitlesStartRequestsDeps = Pick<AdapterContext, "config" | "lifecycle" | "getScheduler"> & {
  subtitlesSwitch: Pick<SubtitlesSwitch, "handleToggleSubtitles" | "switchSubtitlesFetcher">
}

export class SubtitlesStartRequests {
  private readonly config: SubtitlesStartRequestsDeps["config"]
  private readonly lifecycle: SubtitlesStartRequestsDeps["lifecycle"]
  private readonly getScheduler: SubtitlesStartRequestsDeps["getScheduler"]
  private readonly subtitlesSwitch: SubtitlesStartRequestsDeps["subtitlesSwitch"]
  private firstPlayStartAbortController: AbortController | null = null

  constructor({ config, lifecycle, getScheduler, subtitlesSwitch }: SubtitlesStartRequestsDeps) {
    this.config = config
    this.lifecycle = lifecycle
    this.getScheduler = getScheduler
    this.subtitlesSwitch = subtitlesSwitch
  }

  async tryAutoStartSubtitles() {
    const generation = this.lifecycle.playerGeneration.current()
    const config = await getLocalConfig()
    if (this.lifecycle.isPlayerSuperseded(generation)) return
    // Like a platform set to "off", simple mode's Video Subtitles switch stops this from the
    // next video on; the player button and the shortcut go when the page reloads.
    const autoStart =
      config !== null &&
      isFeatureOn(config, "videoSubtitles") &&
      config.videoSubtitles?.platforms?.[this.config.platform] === "auto"

    const learningOpen = subtitlesStore.get(subtitlesSidebarOpenAtom)

    if (!autoStart && !learningOpen) return

    if (this.config.embedded) {
      const video = this.getScheduler()?.getVideoElement()
      if (!video) return

      if (video.paused) {
        this.cancelFirstPlayStart()
        this.firstPlayStartAbortController = new AbortController()
        video.addEventListener("playing", () => this.toggleSubtitlesWithSource(true, "auto"), {
          once: true,
          signal: this.firstPlayStartAbortController.signal,
        })
        return
      }
    }

    this.toggleSubtitlesWithSource(true, "auto")
  }

  // A choice the reader makes before the first play outranks the automatic start.
  cancelFirstPlayStart() {
    this.firstPlayStartAbortController?.abort()
    this.firstPlayStartAbortController = null
  }

  toggleSubtitlesWithSource(enabled: boolean, source: SubtitlesToggleSource) {
    if (source !== "auto") this.cancelFirstPlayStart()
    this.subtitlesSwitch.handleToggleSubtitles(enabled, {
      // Only an automatic start goes quiet: a reader who asked still hears why nothing came.
      quiet: source === "auto" && QUIET_AUTO_START_PLATFORMS.has(this.config.platform),
    })
  }
}
