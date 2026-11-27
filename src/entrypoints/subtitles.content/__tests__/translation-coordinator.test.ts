import type { TranslationCoordinatorOptions } from "../translation-coordinator"
import type { SubtitlesFragment, SubtitlesState } from "@/utils/subtitles/types"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { storage } from "#imports"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import {
  FAILED_BATCH_RETRY_MS,
  SEEK_SETTLE_MS,
  SUBTITLE_GROUP_MAX_FAILURES,
} from "@/utils/constants/subtitles"
import { TranslationCoordinator } from "../translation-coordinator"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function createVideo(overrides: { currentTime?: number; playbackRate?: number } = {}) {
  return {
    currentTime: overrides.currentTime ?? 0,
    playbackRate: overrides.playbackRate ?? 1,
    addEventListener: vi.fn<(...args: any[]) => any>(),
    removeEventListener: vi.fn<(...args: any[]) => any>(),
  }
}

function createCoordinator(
  fragments: () => SubtitlesFragment[],
  video: ReturnType<typeof createVideo>,
  extra: Partial<TranslationCoordinatorOptions> = {},
) {
  const onTranslated = vi.fn<(fragments: SubtitlesFragment[]) => void>()
  const onStateChange = vi.fn<(state: SubtitlesState) => void>()
  const coordinator = new TranslationCoordinator({
    getFragments: fragments,
    getVideoElement: () => video as unknown as HTMLVideoElement,
    getCurrentState: () => "idle",
    segmentationPipeline: null,
    // Two cues a group, so a handful of cues makes several groups.
    batchLimits: { maxItemsPerBatch: 2, maxCharactersPerBatch: 1000 },
    onTranslated,
    onStateChange,
    ...extra,
  })
  return { coordinator, onTranslated, onStateChange }
}

/** Cues every 2 s, 2 s long: line i starts at 2000·i. */
function cues(count: number): SubtitlesFragment[] {
  return Array.from({ length: count }, (_, index) => ({
    text: `line ${index}`,
    start: index * 2000,
    end: index * 2000 + 2000,
  }))
}

/**
 * The config the coordinator loads. The default provider carries the key a real
 * install needs before subtitles may call a remote endpoint; the key-guard tests
 * override it.
 */
async function storeConfig(
  batchLimits?: {
    maxItemsPerBatch: number
    maxCharactersPerBatch: number
  },
  providerOverrides: { apiKey?: string; baseURL?: string } = { apiKey: "sk-test" },
) {
  const providerId = DEFAULT_CONFIG.videoSubtitles.providerId
  await storage.setItem(`local:${CONFIG_STORAGE_KEY}`, {
    ...DEFAULT_CONFIG,
    providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) =>
      provider.id === providerId ? { ...provider, ...providerOverrides } : provider,
    ),
    ...(batchLimits && {
      videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, batchQueueConfig: batchLimits },
    }),
  })
}

/** The group translator as the coordinator sees it: answers every cue it was sent. */
async function stubGroupTranslator(
  answer: (input: { cues: readonly { id: number; text: string }[] }) => {
    id: number
    text: string
  }[] = (input) => input.cues.map((cue) => ({ id: cue.id, text: `t:${cue.text}` })),
) {
  const groupTranslator = await import("@/utils/subtitles/processor/group-translator")
  return vi.spyOn(groupTranslator, "translateSubtitleGroup").mockImplementation(async (input) => {
    const items = answer(input)
    input.onItems?.(items)
    return items
  })
}

/** Another group's error that no retry gets past: a wrong key. */
function wrongKeyError() {
  return Object.assign(new Error("Unauthorized"), {
    name: "AI_APICallError",
    statusCode: 401,
  })
}

describe("translation coordinator loading state", () => {
  it("sets loading for the active untranslated cue", () => {
    const { coordinator, onStateChange } = createCoordinator(
      () => [{ text: "hello", start: 0, end: 1000 }],
      createVideo({ currentTime: 0.5 }),
    )

    ;(coordinator as any).updateLoadingStateAt(500, [{ text: "hello", start: 0, end: 1000 }])

    expect(onStateChange).toHaveBeenCalledWith("loading")
  })

  it("does not keep loading in a cue gap just because the next cue is untranslated", () => {
    const fragments = [
      { text: "hello", start: 0, end: 1000 },
      { text: "world", start: 2000, end: 3000 },
    ]
    const { coordinator, onStateChange } = createCoordinator(
      () => fragments,
      createVideo({ currentTime: 1.5 }),
    )

    // Pretend we were loading on the previous cue.
    ;(coordinator as any).lastEmittedState = "loading"
    ;(coordinator as any).updateLoadingStateAt(1500, fragments)

    expect(onStateChange).toHaveBeenCalledWith("idle")
  })

  it("keeps a failed cue's error up through the gap before the next, and shows that one's own", () => {
    const fragments = [
      { text: "hello", start: 0, end: 1000 },
      { text: "world", start: 2000, end: 3000 },
      { text: "again", start: 4000, end: 5000 },
    ]
    const { coordinator, onStateChange } = createCoordinator(
      () => fragments,
      createVideo({ currentTime: 0.5 }),
    )
    const offline = { error: new Error("Failed to fetch"), waiting: true }
    ;(coordinator as any).failedCues = new Map([
      [0, offline],
      [2000, offline],
      [4000, { error: new Error("Internal server error"), waiting: true }],
    ])

    ;(coordinator as any).updateLoadingStateAt(500, fragments)
    ;(coordinator as any).updateLoadingStateAt(1500, fragments)
    ;(coordinator as any).updateLoadingStateAt(2500, fragments)
    ;(coordinator as any).updateLoadingStateAt(4500, fragments)

    // Not taken down in the gap, and not shown twice; the third cue failed on its own.
    expect(onStateChange.mock.calls).toEqual([
      ["error", { message: "Failed to fetch", persistent: true }],
      ["error", { message: "Internal server error", persistent: true }],
    ])

    // A group came back: in a gap, the error goes.
    ;(coordinator as any).failedCues.clear()
    ;(coordinator as any).updateLoadingStateAt(3500, fragments)
    expect(onStateChange).toHaveBeenLastCalledWith("idle")
  })

  it("clears adapter loading during a music intro with no active cue", () => {
    const fragments = [{ text: "lyrics start later", start: 30_000, end: 31_000 }]
    const { coordinator, onStateChange } = createCoordinator(
      () => fragments,
      createVideo({ currentTime: 5 }),
      { getCurrentState: () => "loading" },
    )

    // Coordinator starts with lastEmittedState = "idle", which previously skipped clear.
    ;(coordinator as any).updateLoadingStateAt(5_000, fragments)

    expect(onStateChange).toHaveBeenCalledWith("idle")
  })
})

describe("translation coordinator groups", () => {
  beforeEach(async () => {
    await storeConfig({ maxItemsPerBatch: 2, maxCharactersPerBatch: 1000 })
  })

  it("sends one request per group, cut at the item limit", async () => {
    const spy = await stubGroupTranslator()
    const { coordinator } = createCoordinator(() => cues(6), createVideo())

    coordinator.start()
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(3))
    coordinator.stop()

    expect(spy.mock.calls.map(([input]) => input.cues.map((cue) => cue.text))).toEqual([
      ["line 0", "line 1"],
      ["line 2", "line 3"],
      ["line 4", "line 5"],
    ])
  })

  it("stops a group at the character limit", async () => {
    await storeConfig({ maxItemsPerBatch: 10, maxCharactersPerBatch: 25 })
    const spy = await stubGroupTranslator()
    const fragments = Array.from({ length: 6 }, (_, index) => ({
      text: "ten chars!",
      start: index * 2000,
      end: index * 2000 + 2000,
    }))
    const { coordinator } = createCoordinator(() => fragments, createVideo())

    coordinator.start()
    await vi.waitFor(() => expect(spy.mock.calls.length).toBeGreaterThan(0))
    coordinator.stop()

    expect(spy.mock.calls.every(([input]) => input.cues.length === 2)).toBe(true)
  })

  it("widens the translation look-ahead window with playback rate", async () => {
    async function sentStartsAtRate(playbackRate: number): Promise<number[]> {
      const spy = await stubGroupTranslator()
      // Only reachable at higher rates.
      const fragments = [{ text: "far", start: 60_000, end: 61_000 }]
      const { coordinator } = createCoordinator(() => fragments, createVideo({ playbackRate }))

      coordinator.start()
      await new Promise((resolve) => setTimeout(resolve, 0))
      coordinator.stop()

      const starts = spy.mock.calls.flatMap(([input]) => input.cues.map((cue) => cue.id))
      spy.mockRestore()
      return starts
    }

    // 1x: 30s window excludes the 60s cue.
    expect(await sentStartsAtRate(1)).toEqual([])
    // 3x: 90s window now reaches the 60s cue.
    expect(await sentStartsAtRate(3)).toEqual([1])
  })

  it("hands the next group the previous group's tail as read-only context", async () => {
    const spy = await stubGroupTranslator()
    const { coordinator } = createCoordinator(() => cues(4), createVideo())

    coordinator.start()
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2))
    coordinator.stop()

    const [first, second] = spy.mock.calls.map(([input]) => input)
    expect(first!.previousContext).toEqual([])
    // Each group is read against the tail of the one before it.
    expect(second!.previousContext.map((cue) => cue.text)).toEqual(["line 0", "line 1"])
    expect(second!.cues.map((cue) => cue.text)).toEqual(["line 2", "line 3"])
  })

  it("renders each line as it streams in, without waiting for the group to finish", async () => {
    const groupTranslator = await import("@/utils/subtitles/processor/group-translator")
    let finishGroup!: () => void
    const groupFinished = new Promise<void>((resolve) => {
      finishGroup = resolve
    })
    const spy = vi
      .spyOn(groupTranslator, "translateSubtitleGroup")
      .mockImplementation(async (input) => {
        // The first line of the group is written while the rest is still coming.
        input.onItems?.([{ id: input.cues[0]!.id, text: `t:${input.cues[0]!.text}` }])
        await groupFinished
        return input.cues.map((cue) => ({ id: cue.id, text: `t:${cue.text}` }))
      })
    const { coordinator, onTranslated } = createCoordinator(() => cues(2), createVideo())

    coordinator.start()
    // The first line is on screen while the group request is still open.
    await vi.waitFor(() =>
      expect(onTranslated).toHaveBeenCalledWith([
        expect.objectContaining({ text: "line 0", translation: "t:line 0" }),
      ]),
    )
    expect(spy).toHaveBeenCalledTimes(1)

    finishGroup()
    await vi.waitFor(() => expect(onTranslated).toHaveBeenCalledTimes(2))
    coordinator.stop()

    expect(onTranslated).toHaveBeenLastCalledWith([
      expect.objectContaining({ text: "line 1", translation: "t:line 1" }),
    ])
  })

  it("does not chain another group after stop", async () => {
    const groupTranslator = await import("@/utils/subtitles/processor/group-translator")
    const pending: Array<{
      input: { cues: readonly { id: number; text: string }[]; onItems?: (items: any[]) => void }
      resolve: (items: { id: number; text: string }[]) => void
    }> = []
    const spy = vi.spyOn(groupTranslator, "translateSubtitleGroup").mockImplementation(
      (input) =>
        new Promise((resolve) => {
          pending.push({ input, resolve })
        }),
    )
    const { coordinator, onTranslated } = createCoordinator(() => cues(6), createVideo())

    coordinator.start()
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(3))
    expect(spy.mock.calls.map(([input]) => input.cues.length)).toEqual([2, 2, 2])

    coordinator.stop()
    // The groups still in flight finish, items and all.
    for (const { input, resolve } of pending) {
      const items = input.cues.map((cue) => ({ id: cue.id, text: `t:${cue.text}` }))
      input.onItems?.(items)
      resolve(items)
    }
    await new Promise((resolve) => setTimeout(resolve, 0))

    // In-flight groups may finish, but stop must not apply them or chain another.
    expect(spy).toHaveBeenCalledTimes(3)
    expect(onTranslated).not.toHaveBeenCalled()
  })

  it("does not apply in-flight results after stop then start", async () => {
    const groupTranslator = await import("@/utils/subtitles/processor/group-translator")
    const resolvers: Array<{
      input: { cues: readonly { id: number; text: string }[]; onItems?: (items: any[]) => void }
      resolve: (items: { id: number; text: string }[]) => void
    }> = []
    const spy = vi.spyOn(groupTranslator, "translateSubtitleGroup").mockImplementation(
      (input) =>
        new Promise((resolve) => {
          resolvers.push({ input, resolve })
        }),
    )
    const { coordinator, onTranslated } = createCoordinator(
      () => [{ text: "a", start: 0, end: 1000 }],
      createVideo({ currentTime: 0.2 }),
    )

    coordinator.start()
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1))

    coordinator.stop()
    coordinator.start()
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2))

    // Stale first-run result: the cue it names no longer belongs to this run.
    const stale = resolvers[0]!
    stale.input.onItems?.([{ id: 1, text: "STALE" }])
    stale.resolve([{ id: 1, text: "STALE" }])
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(onTranslated).not.toHaveBeenCalled()

    // Current-run result.
    const fresh = resolvers[1]!
    fresh.input.onItems?.([{ id: 1, text: "FRESH" }])
    fresh.resolve([{ id: 1, text: "FRESH" }])
    await vi.waitFor(() =>
      expect(onTranslated).toHaveBeenCalledWith([
        expect.objectContaining({ translation: "FRESH" }),
      ]),
    )

    coordinator.stop()
  })

  it("invalidates translated bookkeeping when the same start is recut", () => {
    let fragments = [{ text: "hello world", start: 0, end: 2000 }]
    const { coordinator } = createCoordinator(() => fragments, createVideo({ currentTime: 0.2 }))

    // noteFragmentListChanged is a no-op when inactive.
    ;(coordinator as any).active = true
    ;(coordinator as any).translatedStarts.add(0)
    ;(coordinator as any).knownIdentities.set(0, "2000\0hello world")

    // AI re-segmentation keeps start=0 but shortens the cue.
    fragments = [
      { text: "hello", start: 0, end: 1000 },
      { text: "world", start: 1000, end: 2000 },
    ]
    coordinator.noteFragmentListChanged()

    // Old completion must be invalidated so the recut line can be translated again.
    expect((coordinator as any).translatedStarts.has(0)).toBe(false)
    // Old baseline identity must not stick around as if still valid.
    expect((coordinator as any).knownIdentities.get(0)).not.toBe("2000\0hello world")
  })
})

describe("translation coordinator provider key guard", () => {
  beforeEach(async () => {
    await storeConfig({ maxItemsPerBatch: 2, maxCharactersPerBatch: 1000 })
  })

  it("sends nothing and asks for a key once when the provider has none", async () => {
    await storeConfig(
      { maxItemsPerBatch: 2, maxCharactersPerBatch: 1000 },
      { apiKey: "", baseURL: "https://api.deepseek.com/v1" },
    )
    const spy = await stubGroupTranslator()
    const video = createVideo()
    const { coordinator, onStateChange } = createCoordinator(() => cues(4), video)

    coordinator.start()
    await new Promise((resolve) => setTimeout(resolve, 0))
    // Further playback must not retry it per cue or per pass.
    for (let seconds = 1; seconds <= 3; seconds++) {
      video.currentTime = seconds
      coordinator.requestTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }

    expect(spy).not.toHaveBeenCalled()
    // One prompt, in the page path's own words, and it stays up.
    expect(onStateChange.mock.calls.filter(([state]) => state === "error")).toEqual([
      ["error", { message: "noAPIKeyConfig.warning", persistent: true }],
    ])
    coordinator.stop()
  })

  it("sends normally when the provider has a key", async () => {
    const spy = await stubGroupTranslator()
    const { coordinator } = createCoordinator(() => cues(2), createVideo())

    coordinator.start()
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1))
    coordinator.stop()
  })

  it("still sends to a loopback endpoint without a key", async () => {
    await storeConfig(
      { maxItemsPerBatch: 2, maxCharactersPerBatch: 1000 },
      { apiKey: "", baseURL: "http://127.0.0.1:3425/v1" },
    )
    const spy = await stubGroupTranslator()
    const { coordinator } = createCoordinator(() => cues(2), createVideo())

    coordinator.start()
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1))
    coordinator.stop()
  })

  it("sends nothing for a provider whose key is only whitespace", async () => {
    await storeConfig(
      { maxItemsPerBatch: 2, maxCharactersPerBatch: 1000 },
      { apiKey: "   ", baseURL: "https://api.deepseek.com/v1" },
    )
    const spy = await stubGroupTranslator()
    const { coordinator, onStateChange } = createCoordinator(() => cues(2), createVideo())

    coordinator.start()
    await vi.waitFor(() =>
      expect(onStateChange).toHaveBeenCalledWith("error", {
        message: "noAPIKeyConfig.warning",
        persistent: true,
      }),
    )
    expect(spy).not.toHaveBeenCalled()
    coordinator.stop()
  })

  it("sends every held group again once the provider gets a key", async () => {
    await storeConfig(
      { maxItemsPerBatch: 2, maxCharactersPerBatch: 1000 },
      { apiKey: "", baseURL: "https://api.deepseek.com/v1" },
    )
    const spy = await stubGroupTranslator()
    const { coordinator, onStateChange } = createCoordinator(() => cues(4), createVideo())

    coordinator.start()
    await vi.waitFor(() =>
      expect(onStateChange).toHaveBeenCalledWith("error", {
        message: "noAPIKeyConfig.warning",
        persistent: true,
      }),
    )
    // Held, not merely failed: nothing was sent, and the prompt showed once.
    expect(spy).not.toHaveBeenCalled()
    expect(onStateChange.mock.calls.filter(([state]) => state === "error")).toHaveLength(1)

    // The key is fixed in the settings tab; nothing tells this tab, so the
    // reader's retry is what lifts the hold.
    await storeConfig({ maxItemsPerBatch: 2, maxCharactersPerBatch: 1000 }, { apiKey: "sk-test" })
    coordinator.retryFailed()

    // Every group held by the missing key goes out again, not just the one cue
    // that would be in view now.
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2))
    coordinator.stop()

    expect(spy.mock.calls.map(([input]) => input.cues.map((cue) => cue.text))).toEqual([
      ["line 0", "line 1"],
      ["line 2", "line 3"],
    ])
  })
})

describe("translation coordinator when a group fails", () => {
  beforeEach(async () => {
    await storeConfig({ maxItemsPerBatch: 2, maxCharactersPerBatch: 1000 })
  })

  it("holds after an error no retry gets past, instead of sending group after group", async () => {
    const groupTranslator = await import("@/utils/subtitles/processor/group-translator")
    const spy = vi
      .spyOn(groupTranslator, "translateSubtitleGroup")
      .mockRejectedValue(wrongKeyError())
    const video = createVideo()
    const { coordinator, onStateChange } = createCoordinator(() => cues(6), video)

    coordinator.start()
    await vi.waitFor(() =>
      expect(onStateChange).toHaveBeenCalledWith("error", {
        message: "Unauthorized",
        persistent: true,
      }),
    )
    const sentWhenHeld = spy.mock.calls.length

    for (let seconds = 1; seconds <= 5; seconds++) {
      video.currentTime = seconds
      coordinator.requestTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }

    expect(spy).toHaveBeenCalledTimes(sentWhenHeld)
    coordinator.stop()
  })

  it("sends the held cues again when the reader retries", async () => {
    const groupTranslator = await import("@/utils/subtitles/processor/group-translator")
    const spy = vi
      .spyOn(groupTranslator, "translateSubtitleGroup")
      .mockRejectedValue(wrongKeyError())
    const { coordinator } = createCoordinator(() => cues(4), createVideo())

    coordinator.start()
    await vi.waitFor(() => expect(spy.mock.calls.length).toBeGreaterThan(0))
    const refused = spy.mock.calls.length

    spy.mockImplementation(async (input) => {
      const items = input.cues.map((cue) => ({ id: cue.id, text: "ok" }))
      input.onItems?.(items)
      return items
    })
    coordinator.retryFailed()

    await vi.waitFor(() => expect(spy.mock.calls.length).toBeGreaterThan(refused))
    coordinator.stop()
  })

  it("gives up on a group after repeated failures, leaving the original text on screen", async () => {
    vi.useFakeTimers()
    const groupTranslator = await import("@/utils/subtitles/processor/group-translator")
    const spy = vi
      .spyOn(groupTranslator, "translateSubtitleGroup")
      .mockRejectedValue(new Error("Failed to fetch"))
    const { coordinator } = createCoordinator(() => cues(2), createVideo())

    coordinator.start()
    for (let attempt = 1; attempt <= SUBTITLE_GROUP_MAX_FAILURES; attempt++) {
      await vi.advanceTimersByTimeAsync(FAILED_BATCH_RETRY_MS)
    }
    const sent = spy.mock.calls.length
    expect(sent).toBe(SUBTITLE_GROUP_MAX_FAILURES)

    // Given up: further passes do not ask again.
    await vi.advanceTimersByTimeAsync(FAILED_BATCH_RETRY_MS * 3)
    expect(spy).toHaveBeenCalledTimes(sent)
    expect((coordinator as any).translatedStarts.has(0)).toBe(true)
    expect((coordinator as any).translatedStarts.has(2000)).toBe(true)

    coordinator.stop()
  })
})

describe("translation coordinator when a cue keeps coming back unanswered", () => {
  beforeEach(async () => {
    await storeConfig({ maxItemsPerBatch: 2, maxCharactersPerBatch: 1000 })
  })

  it("gives up on a cue skipped three times, without giving up the rest of its group", async () => {
    vi.useFakeTimers()
    const groupTranslator = await import("@/utils/subtitles/processor/group-translator")
    const spy = vi
      .spyOn(groupTranslator, "translateSubtitleGroup")
      .mockImplementation(async (input) => {
        // "line 1" is never answered; "line 0" is, on the first pass.
        const items = input.cues
          .filter((cue) => cue.text !== "line 1")
          .map((cue) => ({ id: cue.id, text: `t:${cue.text}` }))
        input.onItems?.(items)
        return items
      })
    const { coordinator } = createCoordinator(() => cues(2), createVideo())

    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    // First pass: the whole group goes, and only "line 1" is left unanswered.
    expect(spy.mock.calls.map(([input]) => input.cues.map((cue) => cue.text))).toEqual([
      ["line 0", "line 1"],
    ])

    // Each miss waits out its 10 s and is asked for again, until the third.
    for (let miss = 2; miss <= SUBTITLE_GROUP_MAX_FAILURES; miss++) {
      await vi.advanceTimersByTimeAsync(FAILED_BATCH_RETRY_MS)
    }
    expect(spy).toHaveBeenCalledTimes(SUBTITLE_GROUP_MAX_FAILURES)

    // Given up: the original text stays, and the cue is never asked for again.
    expect((coordinator as any).translatedStarts.has(2000)).toBe(true)
    expect((coordinator as any).cueFailures.has(2000)).toBe(false)
    await vi.advanceTimersByTimeAsync(FAILED_BATCH_RETRY_MS * 5)
    expect(spy).toHaveBeenCalledTimes(SUBTITLE_GROUP_MAX_FAILURES)

    coordinator.stop()
  })

  it("clears a cue's failure count once it comes back answered", async () => {
    vi.useFakeTimers()
    const groupTranslator = await import("@/utils/subtitles/processor/group-translator")
    let call = 0
    const spy = vi
      .spyOn(groupTranslator, "translateSubtitleGroup")
      .mockImplementation(async (input) => {
        call += 1
        // The second pass answers the line the first one skipped.
        const items = input.cues
          .filter((cue) => call > 1 || cue.text !== "line 1")
          .map((cue) => ({ id: cue.id, text: `t:${cue.text}` }))
        input.onItems?.(items)
        return items
      })
    const { coordinator } = createCoordinator(() => cues(2), createVideo())

    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    expect((coordinator as any).cueFailures.get(2000)).toEqual({
      identity: "4000\u0000line 1",
      count: 1,
    })

    await vi.advanceTimersByTimeAsync(FAILED_BATCH_RETRY_MS)
    expect(spy).toHaveBeenCalledTimes(2)
    expect((coordinator as any).cueFailures.has(2000)).toBe(false)
    expect((coordinator as any).translatedStarts.has(2000)).toBe(true)

    coordinator.stop()
  })

  it("drops a recut cue's failure count so no stale identity is left behind", async () => {
    vi.useFakeTimers()
    const groupTranslator = await import("@/utils/subtitles/processor/group-translator")
    vi.spyOn(groupTranslator, "translateSubtitleGroup").mockImplementation(async (input) => {
      // "line 1" is never answered, so it keeps missing.
      const items = input.cues
        .filter((cue) => cue.text !== "line 1")
        .map((cue) => ({ id: cue.id, text: `t:${cue.text}` }))
      input.onItems?.(items)
      return items
    })
    let fragments = cues(2)
    const { coordinator } = createCoordinator(() => fragments, createVideo())

    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    expect((coordinator as any).cueFailures.get(2000)).toEqual({
      identity: "4000\u0000line 1",
      count: 1,
    })

    // The same start is recut as a shorter line: a different cue.
    fragments = [
      { text: "line 0", start: 0, end: 2000 },
      { text: "line 1", start: 2000, end: 3000 },
    ]
    coordinator.noteFragmentListChanged()

    // The count belonged to the cue that no longer exists, so it goes with it.
    expect((coordinator as any).cueFailures.has(2000)).toBe(false)

    await vi.advanceTimersByTimeAsync(0)
    // The new cue's first miss starts its own count at one.
    expect((coordinator as any).cueFailures.get(2000)).toEqual({
      identity: "3000\u0000line 1",
      count: 1,
    })

    coordinator.stop()
  })
})

describe("translation coordinator seeking", () => {
  beforeEach(async () => {
    await storeConfig({ maxItemsPerBatch: 2, maxCharactersPerBatch: 1000 })
  })

  it("waits for a seek to settle before sending the new place", async () => {
    vi.useFakeTimers()
    const spy = await stubGroupTranslator()
    const video = createVideo()
    // Cues run well past the 30 s look-ahead, so the seek reaches new ones.
    const { coordinator } = createCoordinator(() => cues(40), video)

    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    const sentAtStart = spy.mock.calls.length

    const onSeeking = video.addEventListener.mock.calls.find(([type]) => type === "seeking")![1] as
      | (() => void)
      | undefined
    video.currentTime = 40
    onSeeking?.()

    // Nothing new goes out while the seek settles.
    expect(spy).toHaveBeenCalledTimes(sentAtStart)

    await vi.advanceTimersByTimeAsync(SEEK_SETTLE_MS)
    expect(spy.mock.calls.length).toBeGreaterThan(sentAtStart)

    coordinator.stop()
  })
})
