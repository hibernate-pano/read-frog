import type { SegmentationPipeline } from "./segmentation-pipeline"
import type { Config } from "@/types/config/config"
import type { BatchQueueConfig } from "@/types/config/translate"
import type { SubtitleGroupItem } from "@/types/subtitles-group"
import type {
  SubtitlesProviderResolution,
  SubtitlesVideoContext,
} from "@/utils/subtitles/processor/translator"
import type { StateData, SubtitlesFragment, SubtitlesState } from "@/utils/subtitles/types"
import { storage } from "#imports"
import { configSchema } from "@/types/config/config"
import { getLocalConfig } from "@/utils/config/storage"
import { CONFIG_STORAGE_KEY } from "@/utils/constants/config"
import {
  FAILED_BATCH_RETRY_MS,
  SEEK_SETTLE_MS,
  SUBTITLE_GROUP_CONTEXT_WINDOW,
  SUBTITLE_GROUP_MAX_FAILURES,
  TRANSLATE_LOOK_AHEAD_MS,
} from "@/utils/constants/subtitles"
import { DEFAULT_BATCH_CONFIG } from "@/utils/constants/translate"
import { i18n } from "@/utils/i18n"
import { createLogger } from "@/utils/logging/logger"
import { isPermanentRequestError } from "@/utils/request/retry-policy"
import { effectiveLookAheadMs } from "@/utils/subtitles/lookahead"
import { takeBatch } from "@/utils/subtitles/processor/group-batch"
import { translateSubtitleGroup } from "@/utils/subtitles/processor/group-translator"
import {
  getSubtitlesPassLimits,
  resolveSubtitlesProvider,
} from "@/utils/subtitles/processor/translator"
import { adPlayingAtom, subtitlesStore } from "./atoms"

const log = createLogger("subtitles/translation-coordinator")

export interface TranslationCoordinatorOptions {
  getFragments: () => SubtitlesFragment[]
  getVideoElement: () => HTMLVideoElement | null
  getCurrentState: () => SubtitlesState
  segmentationPipeline: SegmentationPipeline | null
  onTranslated: (fragments: SubtitlesFragment[]) => void
  onStateChange: (state: SubtitlesState, data?: Omit<StateData, "state">) => void
  /** Limits for one group (see `getSubtitlesPassLimits`); kept current from config while running. */
  batchLimits?: BatchQueueConfig
}

function fragmentIdentity(fragment: Pick<SubtitlesFragment, "end" | "text">): string {
  return `${fragment.end}\0${fragment.text}`
}

/**
 * Every group after would fail the same way: the error is one no retry gets
 * past — an access denial, a wrong key, an empty balance, no permission, a
 * wrong model (`isPermanentRequestError`).
 */
function failsEveryGroup(error: unknown): boolean {
  return isPermanentRequestError(error)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * What the reader is told when subtitles cannot start at all. A missing key gets
 * the page path's own words — same blocker, same fix, same place to fix it. The
 * other two keep the wording they had.
 */
function providerUnavailableMessage(
  status: Exclude<SubtitlesProviderResolution["status"], "ok">,
): string {
  if (status === "missingApiKey") {
    return i18n.t("noAPIKeyConfig.warning")
  }
  return status === "none"
    ? "No subtitle provider is selected"
    : "The subtitle provider cannot be prompted"
}

function groupKey(group: readonly SubtitlesFragment[]): string {
  return `${group[0]?.start ?? 0}:${group.at(-1)?.start ?? 0}`
}

export class TranslationCoordinator {
  /** Starts sent to the provider and not back yet. */
  private translatingStarts = new Set<number>()
  private translatedStarts = new Set<number>()
  /** Identity of the cue (end+text) associated with a booked start. */
  private knownIdentities = new Map<number, string>()
  /**
   * Cues that failed since a group last came back, with the error, and whether
   * they still wait out their 10 s: see `handleFailedGroup`. A group coming back
   * clears them all.
   */
  private failedCues = new Map<number, { error: unknown; waiting: boolean }>()
  /**
   * How many times one group has failed in a row. At
   * `SUBTITLE_GROUP_MAX_FAILURES` its cues are given up on: they show the
   * original text and are not asked for again, instead of every cue on screen
   * reporting an error for the whole video.
   */
  private groupFailures = new Map<string, number>()
  /**
   * How many times one cue has come back without a usable answer, keyed by its
   * start, with the identity (`end+text`) the count belongs to: a recut line is
   * a new cue and starts over. At `SUBTITLE_GROUP_MAX_FAILURES` the cue is given
   * up on the way a failed group is — it keeps the original text and is not
   * asked for again. Counted per cue, not per group, and independently of
   * `groupFailures`: a model can skip the same line every time while the rest
   * of its group answers fine, and neither counter stands in for the other.
   */
  private cueFailures = new Map<number, { identity: string; count: number }>()
  /** The previous group's tail: read-only context for the next request. */
  private previousGroupTail: SubtitlesFragment[] = []
  /** Set by `hold`: nothing is sent until `retryFailed`. */
  private held = false
  /** False after stop(); blocks chained ticks and in-flight result application. */
  private active = false
  /** Bumped on stop() so in-flight groups cannot apply after stop/start. */
  private runId = 0
  private lastEmittedState: SubtitlesState = "idle"
  /** The error last shown for a failed cue: another cue's error replaces it. */
  private lastEmittedMessage: string | undefined
  private videoContext: SubtitlesVideoContext = { videoTitle: "", subtitlesTextContent: "" }
  private listenersAttached = false
  /** Pending while a seek settles: see `handleSeeking`. */
  private seekSettleTimer: ReturnType<typeof setTimeout> | undefined

  private getFragments: () => SubtitlesFragment[]
  private getVideoElement: () => HTMLVideoElement | null
  private getCurrentState: () => SubtitlesState
  private segmentationPipeline: SegmentationPipeline | null
  private onTranslated: (fragments: SubtitlesFragment[]) => void
  private onStateChange: (state: SubtitlesState, data?: Omit<StateData, "state">) => void
  private batchLimits: BatchQueueConfig
  private unwatchConfig: (() => void) | null = null

  constructor(options: TranslationCoordinatorOptions) {
    this.batchLimits = options.batchLimits ?? DEFAULT_BATCH_CONFIG
    this.getFragments = options.getFragments
    this.getVideoElement = options.getVideoElement
    this.getCurrentState = options.getCurrentState
    this.segmentationPipeline = options.segmentationPipeline
    this.onTranslated = options.onTranslated
    this.onStateChange = options.onStateChange
  }

  start(videoContext?: SubtitlesVideoContext) {
    if (videoContext !== undefined) {
      this.videoContext = videoContext
    }

    const video = this.getVideoElement()
    if (!video) return

    this.active = true
    this.attachVideoListeners(video)
    this.watchProviderSettings()

    if (this.segmentationPipeline) {
      this.segmentationPipeline.start()
    }

    this.handleTranslationTick()
  }

  stop() {
    this.active = false
    this.runId += 1
    // What was on its way is void now (runId): a subsequent start() asks again.
    this.translatingStarts.clear()
    this.detachVideoListeners()
    this.unwatchProviderSettings()
    this.segmentationPipeline?.stop()
  }

  /** Kick a nearby pass without waiting for the next timeupdate (e.g. after an ad). */
  requestTick() {
    if (!this.active) return
    this.handleTranslationTick()
  }

  reset() {
    this.active = false
    this.runId += 1
    this.detachVideoListeners()
    this.unwatchProviderSettings()
    this.translatingStarts.clear()
    this.translatedStarts.clear()
    this.knownIdentities.clear()
    this.failedCues.clear()
    this.groupFailures.clear()
    this.cueFailures.clear()
    this.previousGroupTail = []
    this.held = false
    this.lastEmittedState = "idle"
    this.videoContext = { videoTitle: "", subtitlesTextContent: "" }
  }

  /**
   * Group limits as `config` has them. The watcher below keeps them current
   * while running; a session resumed after subtitles were off passes the config
   * it resumes with, as a change made in between reached no watcher.
   */
  applyConfig(config: Config) {
    this.batchLimits = getSubtitlesPassLimits(config)
  }

  /**
   * Settings apply mid-video, as they already do for the background queue. A new
   * provider also lifts a hold: the reader may have switched just for it.
   */
  private watchProviderSettings() {
    if (this.unwatchConfig) return
    this.unwatchConfig = storage.watch<Config>(`local:${CONFIG_STORAGE_KEY}`, (next, previous) => {
      const parsed = configSchema.safeParse(next)
      if (!parsed.success) return
      this.applyConfig(parsed.data)
      if (parsed.data.videoSubtitles.providerId !== previous?.videoSubtitles?.providerId) {
        this.retryFailed()
      }
    })
  }

  private unwatchProviderSettings() {
    this.unwatchConfig?.()
    this.unwatchConfig = null
  }

  private attachVideoListeners(video: HTMLVideoElement) {
    if (this.listenersAttached) return
    video.addEventListener("timeupdate", this.handleTranslationTick)
    // From a seek starting, not from it ending: the new place is asked for while the player
    // may still buffer it, instead of after.
    video.addEventListener("seeking", this.handleSeeking)
    video.addEventListener("seeked", this.handleTranslationTick)
    if (this.segmentationPipeline) {
      video.addEventListener("seeked", this.handleSeek)
    }
    globalThis.document?.addEventListener("visibilitychange", this.handleVisibilityChange)
    this.listenersAttached = true
  }

  private detachVideoListeners() {
    clearTimeout(this.seekSettleTimer)
    this.seekSettleTimer = undefined
    if (!this.listenersAttached) return
    const video = this.getVideoElement()
    if (video) {
      video.removeEventListener("timeupdate", this.handleTranslationTick)
      video.removeEventListener("seeking", this.handleSeeking)
      video.removeEventListener("seeked", this.handleTranslationTick)
      video.removeEventListener("seeked", this.handleSeek)
    }
    globalThis.document?.removeEventListener("visibilitychange", this.handleVisibilityChange)
    this.listenersAttached = false
  }

  /**
   * Fixing a key happens in another tab, and nothing tells this one when the
   * reader has done it there: coming back is the cue to try the held cues again.
   * Still failing, they hold again, and the video isn't asked about twice.
   */
  private handleVisibilityChange = () => {
    if (this.held && document.visibilityState === "visible") {
      this.retryFailed()
    }
  }

  clearFailed() {
    this.failedCues.clear()
    this.held = false
  }

  /**
   * Lifts a hold, so the cues it held go out again, as after a switch away from a provider
   * that refused; failed cues go again too, without waiting out their 10 s. Sent now rather
   * than on the next timeupdate, which a paused video never sends; the tick also takes down
   * the error the hold left up.
   */
  retryFailed() {
    this.clearFailed()
    this.groupFailures.clear()
    this.cueFailures.clear()
    this.requestTick()
  }

  /**
   * Drop bookkeeping for starts that no longer exist, or whose cue identity
   * (end+text) changed after AI re-segmentation — same start can be a recut line.
   */
  noteFragmentListChanged() {
    if (!this.active) return

    const byStart = new Map(this.getFragments().map((fragment) => [fragment.start, fragment]))
    for (const [start, identity] of this.knownIdentities) {
      const current = byStart.get(start)
      if (!current || fragmentIdentity(current) !== identity) {
        this.forgetStart(start)
      }
    }

    this.handleTranslationTick()
  }

  private forgetStart(start: number) {
    this.knownIdentities.delete(start)
    this.translatingStarts.delete(start)
    this.translatedStarts.delete(start)
    this.failedCues.delete(start)
    this.cueFailures.delete(start)
  }

  private rememberIdentity(fragment: SubtitlesFragment) {
    this.knownIdentities.set(fragment.start, fragmentIdentity(fragment))
  }

  /**
   * Nothing is sent until a seek settles, `SEEK_SETTLE_MS` after it starts, and another seek
   * meanwhile starts the wait again. A held seek key then sends once, for where it lands:
   * each step is a whole seek of its own when the player is quick, so only time tells the
   * steps from separate seeks. Only requests wait: the badge or error follows at once.
   */
  private handleSeeking = () => {
    clearTimeout(this.seekSettleTimer)
    this.seekSettleTimer = setTimeout(() => {
      this.seekSettleTimer = undefined
      this.handleTranslationTick()
    }, SEEK_SETTLE_MS)
    this.handleTranslationTick()
  }

  private handleTranslationTick = () => {
    if (!this.active) return
    // Ad timeline can freeze or jump; do not translate against main-video cues mid-ad.
    if (subtitlesStore.get(adPlayingAtom)) return
    // Nothing goes out, and the error stays up, until the reader retries.
    if (this.held) return

    const video = this.getVideoElement()
    if (!video) return

    const currentTimeMs = video.currentTime * 1000
    const fragments = this.getFragments()

    this.updateLoadingStateAt(currentTimeMs, fragments)
    // A seek is settling: it sends once it has (`handleSeeking`).
    if (this.seekSettleTimer !== undefined) return

    if (
      this.segmentationPipeline &&
      !this.segmentationPipeline.isRunning &&
      this.segmentationPipeline.hasUnprocessedChunks()
    ) {
      this.segmentationPipeline.restart()
    }

    this.sendNearbyGroups(currentTimeMs, fragments, video.playbackRate)
  }

  /**
   * Every untranslated cue in the look-ahead window goes now, in full groups, and the
   * queue paces them: once a seek settles the new place is asked for at once, whatever the
   * old one still waits on. The window decides when to request, not how much — a group takes
   * the cues after the window too, as topping up only the cues that just scrolled into it
   * sent one line per request during playback. A failed cue waits out its 10 s first.
   */
  private sendNearbyGroups(
    currentTimeMs: number,
    fragments: SubtitlesFragment[],
    playbackRate: number | undefined,
  ) {
    const windowEndMs = currentTimeMs + effectiveLookAheadMs(TRANSLATE_LOOK_AHEAD_MS, playbackRate)
    const pending = fragments.filter(
      (f) =>
        !this.translatedStarts.has(f.start) &&
        !this.translatingStarts.has(f.start) &&
        !this.failedCues.get(f.start)?.waiting &&
        f.start >= currentTimeMs - 5000,
    )

    while (pending.length > 0 && pending[0]!.start <= windowEndMs) {
      const group = takeBatch(pending, this.batchLimits)
      pending.splice(0, group.length)
      void this.translateGroup(group)
    }
  }

  /**
   * One group of cues, one request (design §4.3).
   *
   * The ids are the cues' positions in the live fragment list, which makes them
   * unique across the video and lets one answer be matched back exactly. Items
   * are applied as they stream in — the first line renders while the rest of
   * the group is still being written — and each one is checked against the
   * current cue before it lands, so a recut cannot take another line's answer.
   */
  private async translateGroup(group: SubtitlesFragment[]) {
    const runId = this.runId
    const previousContext = this.previousGroupTail
    this.previousGroupTail = group.slice(-SUBTITLE_GROUP_CONTEXT_WINDOW)
    const key = groupKey(group)

    group.forEach((fragment) => {
      this.translatingStarts.add(fragment.start)
      this.rememberIdentity(fragment)
    })

    try {
      const config = await getLocalConfig()
      if (!config) {
        this.handleGroupFailure(group, key, new Error("No configuration loaded"))
        return
      }
      const resolution = await resolveSubtitlesProvider(config, "lineTranslation")
      if (resolution.status !== "ok") {
        // Nothing to prompt: the same verdict for every group after, so hold
        // rather than ask again per group.
        if (!this.held) {
          this.hold(new Error(providerUnavailableMessage(resolution.status)))
        }
        return
      }
      if (!this.isCurrentRun(runId)) return

      const indexByStart = new Map(
        this.getFragments().map((fragment, index) => [fragment.start, index]),
      )
      const byId = new Map<number, SubtitlesFragment>()
      const idByStart = new Map<number, number>()
      const cues: SubtitleGroupItem[] = group.map((fragment) => {
        // 1-based, so id 0 never appears in an answer.
        const id = (indexByStart.get(fragment.start) ?? 0) + 1
        byId.set(id, fragment)
        idByStart.set(fragment.start, id)
        return { id, text: fragment.text }
      })
      const contextCues: SubtitleGroupItem[] = previousContext.map((fragment) => ({
        id: (indexByStart.get(fragment.start) ?? 0) + 1,
        text: fragment.text,
      }))

      const items = await translateSubtitleGroup({
        cues,
        previousContext: contextCues,
        videoContext: this.videoContext,
        config,
        providerRef: resolution.ref,
        onItems: (streamed) => {
          if (!this.isCurrentRun(runId)) return
          this.applyGroupItems(streamed, byId)
        },
      })
      if (!this.isCurrentRun(runId)) return

      this.failedCues.clear()
      this.groupFailures.delete(key)

      const answered = new Set(items.map((item) => item.id))
      const missing = group.filter((fragment) => {
        const id = idByStart.get(fragment.start)
        return id === undefined || !answered.has(id)
      })
      if (missing.length > 0) {
        // Lines the model skipped even after the retry: they failed, and go
        // again with the next pass rather than sitting blank forever — unless
        // this is the third pass that skipped them, when one stubborn line
        // would otherwise be asked for on every pass for the rest of the video.
        const retrying: SubtitlesFragment[] = []
        for (const fragment of this.filterIdentityValid(missing)) {
          const identity = fragmentIdentity(fragment)
          const previous = this.cueFailures.get(fragment.start)
          const count = previous?.identity === identity ? previous.count + 1 : 1
          if (count < SUBTITLE_GROUP_MAX_FAILURES) {
            this.cueFailures.set(fragment.start, { identity, count })
            retrying.push(fragment)
            continue
          }
          // Same landing as a group given up on: resolved with no translation.
          // The source track already carries the original text, and this stops
          // the cue from being asked again.
          this.cueFailures.delete(fragment.start)
          this.translatedStarts.add(fragment.start)
          this.failedCues.delete(fragment.start)
          log.debug("Giving up on a line; it keeps the original text", {
            fragment,
            failures: count,
          })
        }
        if (retrying.length > 0) {
          this.handleFailedGroup(
            retrying,
            new Error(`No translation came back for ${retrying.length} line(s)`),
          )
        }
      }
    } catch (error) {
      if (!this.isCurrentRun(runId)) return
      this.handleGroupFailure(group, key, error)
    } finally {
      if (this.isCurrentRun(runId)) {
        this.releaseGroup(group)
        // Sooner than the next timeupdate, which a paused video never sends: the cue on
        // screen may be resolved now, or have failed, and after a group that came back, the
        // failed cues go again.
        this.requestTick()
      }
    }
  }

  /** Land the streamed items on their cues, if the cues are still the ones that were sent. */
  private applyGroupItems(
    items: readonly SubtitleGroupItem[],
    byId: Map<number, SubtitlesFragment>,
  ) {
    const translated: SubtitlesFragment[] = []
    for (const item of items) {
      const fragment = byId.get(item.id)
      if (!fragment) continue
      if (this.filterIdentityValid([fragment]).length === 0) continue
      if (this.translatedStarts.has(fragment.start)) continue
      // An answer landed, so whatever this cue did before is history: the next
      // miss starts its count from one.
      this.cueFailures.delete(fragment.start)
      translated.push({ ...fragment, translation: item.text })
    }
    if (translated.length === 0) return
    translated.forEach((fragment) => this.translatedStarts.add(fragment.start))
    this.onTranslated(translated)
  }

  /**
   * A group that failed: its cues go again 10 s on, or as soon as another group
   * comes back, so a provider that is down is asked every 10 s rather than in a
   * loop. After `SUBTITLE_GROUP_MAX_FAILURES` failures in a row the group is
   * given up on — its cues keep the original text on screen and are not asked
   * for again, which is what a line with no translation has always looked like.
   * An error every group after would repeat holds translation at once instead
   * (`hold`).
   */
  private handleGroupFailure(group: SubtitlesFragment[], key: string, error: unknown) {
    if (failsEveryGroup(error)) {
      if (!this.held) {
        this.hold(error)
      }
      return
    }

    const failures = (this.groupFailures.get(key) ?? 0) + 1
    this.groupFailures.set(key, failures)
    if (failures >= SUBTITLE_GROUP_MAX_FAILURES) {
      this.groupFailures.delete(key)
      for (const fragment of this.filterIdentityValid(group)) {
        // Resolved with no translation: the source track already carries the
        // original line, and this stops the group from being asked again.
        this.translatedStarts.add(fragment.start)
        this.failedCues.delete(fragment.start)
      }
      log.debug("Giving up on a group; its lines keep the original text", {
        group,
        error: errorMessage(error),
      })
      return
    }

    this.handleFailedGroup(group, error)
  }

  private handleFailedGroup(group: SubtitlesFragment[], error: unknown) {
    // A cue recut while its group was out is a new one, with nothing failed yet.
    const failures = this.filterIdentityValid(group).map((fragment) => {
      const failure = { error, waiting: true }
      this.failedCues.set(fragment.start, failure)
      return failure
    })
    // The timer ends the wait, and the next pass sends them, even if the video is paused by
    // then. Not the clock: a timer can fire a little ahead of it, and none would come after.
    setTimeout(() => {
      for (const failure of failures) {
        failure.waiting = false
      }
      this.requestTick()
    }, FAILED_BATCH_RETRY_MS)
  }

  /**
   * An error every group after would repeat, such as a spent balance or a wrong key: the
   * error stays up in place of the captions until the reader retries — back to the tab, or
   * another provider. The translations already on screen are kept for when it goes on.
   */
  private hold(error: unknown) {
    this.held = true
    this.lastEmittedState = "error"
    this.lastEmittedMessage = errorMessage(error)
    this.onStateChange("error", {
      message: this.lastEmittedMessage,
      persistent: true,
    })
  }

  /** Unbooks the group's cues, unless a recut booked their start for another cue meanwhile. */
  private releaseGroup(group: SubtitlesFragment[]) {
    for (const fragment of group) {
      if (this.knownIdentities.get(fragment.start) === fragmentIdentity(fragment)) {
        this.translatingStarts.delete(fragment.start)
      }
    }
  }

  private isCurrentRun(runId: number): boolean {
    return this.active && runId === this.runId
  }

  /** Keep only cues whose start+end+text still match the live fragment list. */
  private filterIdentityValid(fragments: SubtitlesFragment[]): SubtitlesFragment[] {
    const byStart = new Map(this.getFragments().map((fragment) => [fragment.start, fragment]))
    return fragments.filter((fragment) => {
      const current = byStart.get(fragment.start)
      return !!current && current.end === fragment.end && current.text === fragment.text
    })
  }

  private findActiveCue(timeMs: number, fragments: SubtitlesFragment[]): SubtitlesFragment | null {
    return fragments.find((f) => f.start <= timeMs && f.end > timeMs) ?? null
  }

  private isCueResolved(startMs: number): boolean {
    // While held, no cue is on its way: none of them is loading.
    return this.held || this.translatedStarts.has(startMs)
  }

  private updateLoadingStateAt(timeMs: number, fragments: SubtitlesFragment[]) {
    const activeCue = this.findActiveCue(timeMs, fragments)

    // A failed cue shows the error until a group comes back. Between two cues, the next one
    // decides, so the error does not flicker off and on at every gap.
    const cue = activeCue ?? fragments.find((f) => f.start > timeMs)
    const failure =
      cue && !this.isCueResolved(cue.start) ? this.failedCues.get(cue.start) : undefined
    if (failure) {
      const message = errorMessage(failure.error)
      if (this.lastEmittedState === "error" && this.lastEmittedMessage === message) {
        return
      }
      this.lastEmittedState = "error"
      this.lastEmittedMessage = message
      this.onStateChange("error", { message, persistent: true })
      return
    }

    if (activeCue) {
      const nextState: SubtitlesState = this.isCueResolved(activeCue.start) ? "idle" : "loading"
      if (nextState === this.lastEmittedState) return
      this.lastEmittedState = nextState
      this.onStateChange(nextState)
      return
    }

    // Gap / music intro / before first cue: never keep the corner loading badge up.
    // Adapter may have set "loading" before fragments were ready; lastEmittedState can
    // still be "idle" while the scheduler state remains "loading" — always clear it.
    if (this.lastEmittedState === "idle" && this.getCurrentState() !== "loading") {
      return
    }
    this.lastEmittedState = "idle"
    this.onStateChange("idle")
  }

  private handleSeek = () => {
    this.segmentationPipeline?.restart()
  }
}
