import type { AdapterContext } from "./adapter-context"
import type { SourceSubtitlesCache } from "./source-subtitles-cache"
import type { SubtitlesSession } from "./subtitles-session"
import type { SubtitlesSwitch } from "./subtitles-switch"
import type { SubtitlesSource } from "@/utils/constants/subtitles"
import { getLocalConfig } from "@/utils/config/storage"
import { SUBTITLES_SOURCE } from "@/utils/constants/subtitles"
import {
  NoSubtitlesError,
  ToastSubtitlesError,
  TrackFileNotLoadedError,
  VideoNotFoundError,
} from "@/utils/subtitles/errors"
import { showSubtitlesErrorToast } from "@/utils/subtitles/toast"
import { adPlayingAtom, subtitlesStore } from "../atoms"

export interface SubtitlesStartOptions {
  /** Stay silent when the video has no subtitles; see `QUIET_AUTO_START_PLATFORMS`. */
  quiet?: boolean
}

/** The native caption load has no message of its own; the pill shows a spinner. */
export function getLoadingMessage(_source: SubtitlesSource): string | undefined {
  return undefined
}

type SubtitlesStarterDeps = Pick<
  AdapterContext,
  "config" | "lifecycle" | "getScheduler" | "getFetcher"
> & {
  sourceCache: Pick<SourceSubtitlesCache, "getOrLoadSourceSubtitles" | "sourceSubtitles">
  session: Pick<
    SubtitlesSession,
    | "sessionSubtitles"
    | "sessionProcessedFragments"
    | "sessionVideoId"
    | "segmentationPipeline"
    | "translationCoordinator"
    | "clearRuntimeSession"
    | "shouldSkipTranslationForCurrentTrack"
    | "processPassthroughSubtitles"
    | "processTranslatedSubtitles"
  >
  subtitlesSwitch: Pick<
    SubtitlesSwitch,
    "source" | "handleToggleSubtitles" | "switchSubtitlesFetcher"
  >
}

export class SubtitlesStarter {
  private readonly config: SubtitlesStarterDeps["config"]
  private readonly lifecycle: SubtitlesStarterDeps["lifecycle"]
  private readonly getScheduler: SubtitlesStarterDeps["getScheduler"]
  private readonly getFetcher: SubtitlesStarterDeps["getFetcher"]
  private readonly sourceCache: SubtitlesStarterDeps["sourceCache"]
  private readonly session: SubtitlesStarterDeps["session"]
  private readonly subtitlesSwitch: SubtitlesStarterDeps["subtitlesSwitch"]
  // While an ad plays the player hands out the ad's audio track and caption tokens, so a native
  // load that overlapped one can fail for the video itself. It gets one more try after the ad.
  private adOverlappedLoad = false
  private retryAfterAdOperationId: number | null = null

  constructor({
    config,
    lifecycle,
    getScheduler,
    getFetcher,
    sourceCache,
    session,
    subtitlesSwitch,
  }: SubtitlesStarterDeps) {
    this.config = config
    this.lifecycle = lifecycle
    this.getScheduler = getScheduler
    this.getFetcher = getFetcher
    this.sourceCache = sourceCache
    this.session = session
    this.subtitlesSwitch = subtitlesSwitch
  }

  noteAdStarted() {
    this.adOverlappedLoad = true
  }

  runRetryAfterAd() {
    const operationId = this.retryAfterAdOperationId
    this.retryAfterAdOperationId = null
    // Anything newer, or subtitles turned off since, means the failed load no longer stands.
    if (
      operationId === null ||
      !this.lifecycle.switchGeneration.isCurrent(operationId) ||
      this.lifecycle.destroyed ||
      !this.getScheduler()?.isActive()
    ) {
      return
    }

    void this.subtitlesSwitch.switchSubtitlesFetcher(SUBTITLES_SOURCE.NATIVE)
  }

  async startTranslation({ quiet = false }: SubtitlesStartOptions = {}) {
    const operationId = this.lifecycle.switchGeneration.current()
    this.adOverlappedLoad = subtitlesStore.get(adPlayingAtom)
    // Only the caption load is what an ad can break; a failure after it is the translation's own.
    let loadingSource = false

    try {
      const config = await getLocalConfig()
      if (this.lifecycle.destroyed) return false
      const currentVideoId = this.config.getVideoId?.() ?? ""
      const hasCurrentSession =
        this.session.sessionProcessedFragments.length > 0 &&
        this.session.sessionVideoId === currentVideoId
      this.session.sessionVideoId = currentVideoId

      // Only a running session can be resumed, so a fresh start skips the track check.
      const useSameTrack = hasCurrentSession && (await this.getFetcher().shouldUseSameTrack())

      if (useSameTrack && hasCurrentSession) {
        // Translated sessions create a coordinator; passthrough sessions only cache rendered fragments.
        if (this.session.translationCoordinator) {
          // A setting changed while subtitles were off, such as the provider, reached no watcher.
          if (config) {
            this.session.translationCoordinator.applyConfig(config)
          }
          // Clear failed states to allow retry on resume
          this.session.translationCoordinator.clearFailed()
          this.session.segmentationPipeline?.clearFailedStarts()
          this.session.translationCoordinator.start()
        } else {
          this.getScheduler()?.supplementSubtitles(this.session.sessionProcessedFragments)
          this.getScheduler()?.setState("idle")
        }
        return true
      }

      this.session.clearRuntimeSession()
      this.session.sessionVideoId = currentVideoId
      this.getScheduler()?.reset()

      // A quiet start stays invisible until there is something to show.
      if (!quiet) {
        this.getScheduler()?.setState("loading", {
          message: getLoadingMessage(this.subtitlesSwitch.source),
        })
      }

      loadingSource = true
      await this.sourceCache.getOrLoadSourceSubtitles()
      loadingSource = false
      // A newer start, a navigation reset or a leave has superseded this one since it began.
      if (this.lifecycle.isSuperseded(operationId)) return false
      this.session.sessionSubtitles = this.sourceCache.sourceSubtitles

      if (this.session.shouldSkipTranslationForCurrentTrack(config)) {
        this.session.processPassthroughSubtitles()
      } else {
        await this.session.processTranslatedSubtitles(config)
        if (this.lifecycle.isSuperseded(operationId)) return false
      }
      return true
    } catch (error) {
      // Not a failure: the video has none, or an automatic start lost it. Skipping analytics
      // too, since on a quiet site this is most videos and nothing actually ran.
      if (quiet && (error instanceof NoSubtitlesError || error instanceof VideoNotFoundError)) {
        if (this.lifecycle.switchGeneration.isCurrent(operationId)) {
          this.subtitlesSwitch.handleToggleSubtitles(false)
        }
        return false
      }

      // A deliberate teardown — a superseded switch or a navigation — not a
      // failure the user should read about. Its message is the literal string
      // "Aborted", which would otherwise be painted onto the player untranslated.
      if (error instanceof DOMException && error.name === "AbortError") {
        return false
      }

      // A superseded load failing late must not take the retry slot from the current one.
      if (
        loadingSource &&
        this.lifecycle.switchGeneration.isCurrent(operationId) &&
        this.subtitlesSwitch.source === SUBTITLES_SOURCE.NATIVE &&
        this.adOverlappedLoad
      ) {
        this.retryAfterAdOperationId = operationId
        // The ad already ended while this load was running, so retry now instead of reporting.
        if (!subtitlesStore.get(adPlayingAtom)) {
          this.runRetryAfterAd()
          return false
        }
      }

      const errorMessage = error instanceof Error ? error.message : String(error)

      if (error instanceof ToastSubtitlesError) {
        // The loading state has no auto-hide of its own (unlike "error"), so
        // the toast branch has to clear it — otherwise the loading pill stays on
        // the player forever after a wall.
        this.getScheduler()?.setState("idle")
        showSubtitlesErrorToast(errorMessage, error.action)
      } else if (error instanceof NoSubtitlesError) {
        // An empty outcome, not a failure that goes away by itself: the video has
        // no cues. Keep it up until the reader turns subtitles off or picks another.
        this.getScheduler()?.setState("error", {
          message: this.config.silentErrors ? "" : errorMessage,
          persistent: true,
        })
      } else if (error instanceof TrackFileNotLoadedError) {
        // The track is there but its file could not be read. Offer the one action
        // that can help, and keep the message until the reader takes it.
        this.getScheduler()?.setState("error", {
          message: this.config.silentErrors ? "" : errorMessage,
          persistent: true,
          retry: true,
        })
      } else {
        this.getScheduler()?.setState("error", {
          message: this.config.silentErrors ? "" : errorMessage,
        })
      }
      return false
    }
  }
}
