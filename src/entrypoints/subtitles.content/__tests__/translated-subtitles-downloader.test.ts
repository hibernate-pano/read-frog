import type { Config } from "@/types/config/config"
import type { SubtitlesFragment } from "@/utils/subtitles/types"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { DEFAULT_PROVIDER_CONFIG } from "@/utils/constants/providers"
import {
  subtitlesStore,
  TranslatedDownloadPhase,
  translatedSubtitlesDownloadStatusAtom,
} from "../atoms"
import { TranslatedSubtitlesDownloader } from "../translated-subtitles-downloader"

const mocks = vi.hoisted(() => ({
  aiSegmentBlock: vi.fn<(...args: any[]) => any>(),
  downloadSubtitlesAsSrt: vi.fn<(...args: any[]) => any>(),
  fetchSubtitlesSummary: vi.fn<(...args: any[]) => any>(),
  getLocalConfig: vi.fn<(...args: any[]) => any>(),
  resolveSubtitlesProviderRef: vi.fn<(...args: any[]) => any>(),
  toastAdd: vi.fn<(...args: any[]) => any>(),
  translateSubtitleGroup: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/components/ui/base-ui/toast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/ui/base-ui/toast")>()),
  toastManager: { add: mocks.toastAdd },
}))
vi.mock("@/utils/config/storage", () => ({ getLocalConfig: mocks.getLocalConfig }))
vi.mock("@/utils/subtitles/processor/ai-segmentation", () => ({
  aiSegmentBlock: mocks.aiSegmentBlock,
}))
vi.mock("@/utils/subtitles/processor/translator", () => ({
  buildSubtitlesSummaryContextHash: () => "summary-hash",
  resolveSubtitlesProviderRef: mocks.resolveSubtitlesProviderRef,
  fetchSubtitlesSummary: mocks.fetchSubtitlesSummary,
}))
vi.mock("@/utils/subtitles/processor/group-translator", () => ({
  translateSubtitleGroup: mocks.translateSubtitleGroup,
}))
vi.mock("@/utils/subtitles/srt", () => ({ downloadSubtitlesAsSrt: mocks.downloadSubtitlesAsSrt }))

function createConfig({
  aiSegmentation = false,
  targetCode = "zh-Hans",
}: {
  aiSegmentation?: boolean
  targetCode?: Config["language"]["targetCode"]
} = {}): Config {
  const provider = DEFAULT_PROVIDER_CONFIG["openai-compatible"]
  return {
    ...DEFAULT_CONFIG,
    language: { ...DEFAULT_CONFIG.language, sourceCode: "en", targetCode },
    providersConfig: [provider],
    videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, providerId: provider.id, aiSegmentation },
  }
}

function createDownloader(
  fragments: SubtitlesFragment[],
  preSegmented = true,
  trackLanguage = "en",
) {
  const fetcher = {
    fetch: vi.fn<(...args: any[]) => any>().mockResolvedValue(fragments),
    cleanup: vi.fn<(...args: any[]) => any>(),
    shouldUseSameTrack: vi.fn<(...args: any[]) => any>().mockResolvedValue(false),
    getSourceLanguage: () => trackLanguage,
    hasAvailableSubtitles: vi.fn<(...args: any[]) => any>().mockResolvedValue(true),
    isPreSegmented: () => preSegmented,
  }
  return {
    downloader: new TranslatedSubtitlesDownloader(() => fetcher, {
      platform: "youtube",
      selectors: {
        video: "video",
        playerContainer: ".player",
        controlsBar: ".controls",
        nativeSubtitles: ".native",
      },
      events: {},
      getVideoId: () => "video-id",
    }),
    fetcher,
  }
}

function lines(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    text: `Line ${index + 1}.`,
    start: index * 1000,
    end: (index + 1) * 1000,
  }))
}

function translated(fragments: SubtitlesFragment[]) {
  return fragments.map((fragment) => ({ ...fragment, translation: `zh:${fragment.text}` }))
}

interface GroupCue {
  id: number
  text: string
}

/** What the group translator answers for the cues it was sent. */
function answerGroup(cues: readonly GroupCue[]) {
  return cues.map((cue) => ({ id: cue.id, text: `zh:${cue.text}` }))
}

function status() {
  return subtitlesStore.get(translatedSubtitlesDownloadStatusAtom)
}

describe("translatedSubtitlesDownloader", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
    vi.stubGlobal("document", { title: "Test video" })
    subtitlesStore.set(translatedSubtitlesDownloadStatusAtom, {
      phase: TranslatedDownloadPhase.Idle,
      progress: null,
    })
    mocks.getLocalConfig.mockResolvedValue(createConfig())
    // The export resolves one ref up front and threads it into segmentation;
    // a null here would skip the AI path entirely.
    mocks.resolveSubtitlesProviderRef.mockResolvedValue({
      kind: "local",
      config: DEFAULT_PROVIDER_CONFIG["openai-compatible"],
    })
    mocks.fetchSubtitlesSummary.mockResolvedValue(null)
    mocks.translateSubtitleGroup.mockImplementation(async (input: { cues: GroupCue[] }) =>
      answerGroup(input.cues),
    )
  })

  it("uses one config snapshot while reporting batch progress and downloading the full SRT", async () => {
    const config = createConfig()
    // Two groups: the default group size, then the rest.
    const fragments = lines(10)
    const { downloader } = createDownloader(fragments)
    const statuses: Array<ReturnType<typeof status>> = []
    mocks.getLocalConfig.mockResolvedValue(config)
    const unsubscribe = subtitlesStore.sub(translatedSubtitlesDownloadStatusAtom, () =>
      statuses.push(status()),
    )

    await downloader.download()
    unsubscribe()

    expect(mocks.getLocalConfig).toHaveBeenCalledTimes(1)
    // The summary reuses the export's narrowed session ref instead of
    // re-resolving one of its own.
    expect(mocks.fetchSubtitlesSummary).toHaveBeenCalledWith(expect.any(Object), config, {
      kind: "local",
      config: DEFAULT_PROVIDER_CONFIG["openai-compatible"],
    })
    const [firstGroup, secondGroup] = mocks.translateSubtitleGroup.mock.calls.map(
      ([input]) => input as { cues: GroupCue[]; previousContext: GroupCue[]; config: Config },
    )
    expect(firstGroup!.cues).toEqual(
      fragments.slice(0, 8).map((fragment, index) => ({ id: index + 1, text: fragment.text })),
    )
    expect(firstGroup!.previousContext).toEqual([])
    expect(firstGroup!.config).toBe(config)
    expect(secondGroup!.cues).toEqual(
      fragments.slice(8).map((fragment, index) => ({ id: index + 1, text: fragment.text })),
    )
    // Both groups go out in the same window, so neither has a tail to read yet.
    expect(secondGroup!.previousContext).toEqual([])
    expect(statuses).toEqual(
      expect.arrayContaining([
        { phase: TranslatedDownloadPhase.Checking, progress: null },
        { phase: TranslatedDownloadPhase.Preparing, progress: 0 },
        { phase: TranslatedDownloadPhase.Translating, progress: 80 },
        { phase: TranslatedDownloadPhase.Translating, progress: 100 },
        { phase: TranslatedDownloadPhase.Complete, progress: null },
      ]),
    )
    expect(mocks.downloadSubtitlesAsSrt).toHaveBeenCalledWith(
      expect.objectContaining({
        subtitles: translated(fragments).map(({ translation, ...fragment }) => ({
          ...fragment,
          text: translation,
        })),
        videoId: "video-id",
        suffix: "translated",
      }),
    )
  })

  it("translates exported SRT batches with a bounded two-batch window", async () => {
    // Three groups of the default size, so the window has a third to start.
    const fragments = lines(24)
    const pending: Array<{
      cues: GroupCue[]
      previousContext: GroupCue[]
      resolve: (items: { id: number; text: string }[]) => void
    }> = []
    let activeBatches = 0
    let maxActiveBatches = 0
    mocks.translateSubtitleGroup.mockImplementation(
      async (input: { cues: GroupCue[]; previousContext?: GroupCue[] }) => {
        activeBatches += 1
        maxActiveBatches = Math.max(maxActiveBatches, activeBatches)
        const items = await new Promise<{ id: number; text: string }[]>((resolve) =>
          pending.push({ cues: input.cues, previousContext: input.previousContext ?? [], resolve }),
        )
        activeBatches -= 1
        return items
      },
    )
    const { downloader } = createDownloader(fragments)

    const download = downloader.download()
    await vi.waitFor(() => expect(mocks.translateSubtitleGroup).toHaveBeenCalledTimes(2))

    expect(maxActiveBatches).toBe(2)
    expect(pending[0]!.cues.map((cue) => cue.text)).toEqual(
      fragments.slice(0, 8).map((fragment) => fragment.text),
    )
    expect(pending[1]!.cues.map((cue) => cue.text)).toEqual(
      fragments.slice(8, 16).map((fragment) => fragment.text),
    )

    pending[1]!.resolve(answerGroup(pending[1]!.cues))
    await vi.waitFor(() => expect(activeBatches).toBe(1))
    expect(mocks.translateSubtitleGroup).toHaveBeenCalledTimes(2)

    pending[0]!.resolve(answerGroup(pending[0]!.cues))
    await vi.waitFor(() => expect(mocks.translateSubtitleGroup).toHaveBeenCalledTimes(3))
    expect(pending[2]!.cues.map((cue) => cue.text)).toEqual(
      fragments.slice(16).map((fragment) => fragment.text),
    )
    // The group after the window gets the tail of the one before it as context.
    expect(pending[2]!.previousContext.map((cue) => cue.text)).toEqual(
      fragments.slice(14, 16).map((fragment) => fragment.text),
    )

    pending[2]!.resolve(answerGroup(pending[2]!.cues))
    await download

    expect(mocks.downloadSubtitlesAsSrt).toHaveBeenCalledWith(
      expect.objectContaining({
        subtitles: translated(fragments).map(({ translation, ...fragment }) => ({
          ...fragment,
          text: translation,
        })),
      }),
    )
  })

  it("fails closed when one concurrent export batch fails", async () => {
    const fragments = lines(10)
    const slowBatch: {
      cues: GroupCue[]
      resolve: (items: { id: number; text: string }[]) => void
    } = { cues: [], resolve: () => {} }
    mocks.translateSubtitleGroup
      .mockRejectedValueOnce(new Error("Batch failed"))
      .mockImplementationOnce(
        async (input: { cues: GroupCue[] }) =>
          await new Promise<{ id: number; text: string }[]>((resolve) => {
            slowBatch.cues = input.cues
            slowBatch.resolve = resolve
          }),
      )
    const { downloader } = createDownloader(fragments)

    const download = downloader.download()
    await vi.waitFor(() => expect(mocks.translateSubtitleGroup).toHaveBeenCalledTimes(2))
    await download

    expect(mocks.downloadSubtitlesAsSrt).not.toHaveBeenCalled()
    expect(mocks.toastAdd).toHaveBeenCalledWith({ type: "error", title: "Batch failed" })
    expect(status()).toEqual({ phase: TranslatedDownloadPhase.Idle, progress: null })

    slowBatch.resolve(answerGroup(slowBatch.cues))
    await vi.waitFor(() =>
      expect(status()).toEqual({ phase: TranslatedDownloadPhase.Idle, progress: null }),
    )
  })

  it.each([
    ["missing result", (cues: readonly GroupCue[]) => answerGroup(cues).slice(0, -1)],
    [
      "empty translation",
      (cues: readonly GroupCue[]) => cues.map((cue) => ({ id: cue.id, text: "" })),
    ],
  ])("fails closed for an incomplete batch: %s", async (_, answerFor) => {
    const fragments = lines(5)
    mocks.translateSubtitleGroup.mockImplementation(async (input: { cues: GroupCue[] }) =>
      answerFor(input.cues),
    )

    await createDownloader(fragments).downloader.download()

    expect(mocks.downloadSubtitlesAsSrt).not.toHaveBeenCalled()
    expect(mocks.toastAdd).toHaveBeenCalledWith({
      type: "error",
      title: "subtitles.errors.translatedExportIncomplete",
    })
    expect(status()).toEqual({ phase: TranslatedDownloadPhase.Idle, progress: null })
  })

  it("rejects export of a track in another region of the target language", async () => {
    // A pt-PT track for a pt-BR reader: one language, as on pages.
    mocks.getLocalConfig.mockResolvedValue(createConfig({ targetCode: "pt-BR" }))

    await createDownloader(lines(1), true, "pt-PT").downloader.download()

    expect(mocks.translateSubtitleGroup).not.toHaveBeenCalled()
    expect(mocks.toastAdd).toHaveBeenCalledWith({
      type: "error",
      title: "subtitles.errors.translatedExportSameLanguage",
    })
  })

  it("rejects same-language export before showing the preparing state", async () => {
    mocks.getLocalConfig.mockResolvedValue(createConfig({ targetCode: "en" }))
    const statuses: Array<ReturnType<typeof status>> = []
    const unsubscribe = subtitlesStore.sub(translatedSubtitlesDownloadStatusAtom, () =>
      statuses.push(status()),
    )

    await createDownloader(lines(1)).downloader.download()
    unsubscribe()

    expect(mocks.translateSubtitleGroup).not.toHaveBeenCalled()
    expect(mocks.toastAdd).toHaveBeenCalledWith({
      type: "error",
      title: "subtitles.errors.translatedExportSameLanguage",
    })
    expect(statuses).toEqual([
      { phase: TranslatedDownloadPhase.Checking, progress: null },
      { phase: TranslatedDownloadPhase.Idle, progress: null },
    ])
  })

  it("prevents concurrent duplicate downloads", async () => {
    let finish!: () => void
    mocks.translateSubtitleGroup.mockImplementation(async (input: { cues: GroupCue[] }) => {
      await new Promise<void>((resolve) => {
        finish = resolve
      })
      return answerGroup(input.cues)
    })
    const { downloader, fetcher } = createDownloader(lines(1))

    const first = downloader.download()
    await vi.waitFor(() => expect(mocks.translateSubtitleGroup).toHaveBeenCalled())
    const second = downloader.download()
    finish()
    await Promise.all([first, second])

    expect(fetcher.fetch).toHaveBeenCalledTimes(1)
    expect(mocks.downloadSubtitlesAsSrt).toHaveBeenCalledTimes(1)
  })

  it("invalidates an in-flight export on dispose and allows a new download", async () => {
    const fragments = lines(10)
    const finishOldTranslations: Array<{
      cues: GroupCue[]
      resolve: (items: { id: number; text: string }[]) => void
    }> = []
    mocks.translateSubtitleGroup.mockImplementation(async (input: { cues: GroupCue[] }) => {
      if (finishOldTranslations.length < 2) {
        return await new Promise<{ id: number; text: string }[]>((resolve) =>
          finishOldTranslations.push({ cues: input.cues, resolve }),
        )
      }
      return answerGroup(input.cues)
    })
    const { downloader, fetcher } = createDownloader(fragments)

    const oldDownload = downloader.download()
    await vi.waitFor(() => expect(mocks.translateSubtitleGroup).toHaveBeenCalledTimes(2))
    downloader.dispose()
    const newDownload = downloader.download()
    await vi.waitFor(() => expect(mocks.translateSubtitleGroup).toHaveBeenCalledTimes(4))
    await newDownload
    finishOldTranslations[0]!.resolve(answerGroup(finishOldTranslations[0]!.cues))
    finishOldTranslations[1]!.resolve(answerGroup(finishOldTranslations[1]!.cues))
    await oldDownload

    expect(fetcher.fetch).toHaveBeenCalledTimes(2)
    expect(mocks.downloadSubtitlesAsSrt).toHaveBeenCalledTimes(1)
    expect(mocks.toastAdd).not.toHaveBeenCalled()
    expect(status().phase).toBe(TranslatedDownloadPhase.Complete)
  })

  it("falls back to optimized source timing when AI segmentation fails", async () => {
    mocks.getLocalConfig.mockResolvedValue(createConfig({ aiSegmentation: true }))
    mocks.aiSegmentBlock.mockRejectedValue(new Error("Segmentation failed"))

    await createDownloader(
      [
        { text: "Hello.", start: 0, end: 1000 },
        { text: "World.", start: 1000, end: 2000 },
      ],
      false,
    ).downloader.download()

    expect(mocks.aiSegmentBlock).toHaveBeenCalledTimes(1)
    expect(mocks.downloadSubtitlesAsSrt).toHaveBeenCalledWith(
      expect.objectContaining({
        subtitles: [{ text: "zh:Hello. World.", start: 0, end: 2000 }],
      }),
    )
  })

  it("retries unsafe AI segmentation with smaller chunks before falling back", async () => {
    const source = [
      {
        text: "The first half of this transcript segment has enough words to stay readable.",
        start: 0,
        end: 29000,
      },
      {
        text: "The second half should be exported with its original safe timing after retry.",
        start: 30000,
        end: 59000,
      },
    ]
    const retryFirst = [{ ...source[0], text: "Retried first half." }]
    const retrySecond = [{ ...source[1], text: "Retried second half." }]
    mocks.getLocalConfig.mockResolvedValue(createConfig({ aiSegmentation: true }))
    mocks.aiSegmentBlock
      .mockResolvedValueOnce([{ text: "Collapsed.", start: 0, end: 1 }])
      .mockResolvedValueOnce(retryFirst)
      .mockResolvedValueOnce(retrySecond)

    await createDownloader(source, false).downloader.download()

    expect(mocks.aiSegmentBlock).toHaveBeenCalledTimes(3)
    expect(mocks.aiSegmentBlock).toHaveBeenNthCalledWith(1, source, expect.any(Object))
    expect(mocks.aiSegmentBlock).toHaveBeenNthCalledWith(2, [source[0]], expect.any(Object))
    expect(mocks.aiSegmentBlock).toHaveBeenNthCalledWith(3, [source[1]], expect.any(Object))
    expect(mocks.downloadSubtitlesAsSrt).toHaveBeenCalledWith(
      expect.objectContaining({
        subtitles: [
          { text: "zh:Retried first half.", start: 0, end: 29000 },
          { text: "zh:Retried second half.", start: 30000, end: 59000 },
        ],
      }),
    )
  })

  it("falls back to optimized source timing when AI segmentation creates overlapping export cues", async () => {
    const questionText =
      "I was wondering whether you have tested scaling laws when source text is transformed into image inputs across many different controlled experiments."
    mocks.getLocalConfig.mockResolvedValue(createConfig({ aiSegmentation: true }))
    mocks.aiSegmentBlock.mockResolvedValue([
      { text: "Hello.", start: 0, end: 3420 },
      { text: questionText, start: 500, end: 3420 },
    ])

    await createDownloader(
      [
        { text: "Hello.", start: 0, end: 500 },
        { text: questionText, start: 500, end: 3420 },
      ],
      false,
    ).downloader.download()

    expect(mocks.downloadSubtitlesAsSrt).toHaveBeenCalledWith(
      expect.objectContaining({
        subtitles: [
          { text: "zh:Hello.", start: 0, end: 500 },
          { text: `zh:${questionText}`, start: 500, end: 3420 },
        ],
      }),
    )
  })

  it("falls back when optimization hides a raw collapsed AI segment", async () => {
    mocks.getLocalConfig.mockResolvedValue(createConfig({ aiSegmentation: true }))
    mocks.aiSegmentBlock.mockResolvedValue([
      { text: "Hi.", start: 500, end: 501 },
      { text: "OK.", start: 501, end: 1000 },
    ])

    await createDownloader(
      [
        { text: "Hi.", start: 0, end: 500 },
        { text: "OK.", start: 500, end: 1000 },
      ],
      false,
    ).downloader.download()

    expect(mocks.aiSegmentBlock).toHaveBeenCalledTimes(1)
    expect(mocks.downloadSubtitlesAsSrt).toHaveBeenCalledWith(
      expect.objectContaining({
        subtitles: [{ text: "zh:Hi. OK.", start: 0, end: 1000 }],
      }),
    )
  })

  it("falls back to optimized source timing when AI segmentation collapses a cue to a boundary", async () => {
    const followUpText =
      "Actually this next cue contains enough words that it should remain separate from the short greeting during subtitle optimization across many different transcript timing examples."
    mocks.getLocalConfig.mockResolvedValue(createConfig({ aiSegmentation: true }))
    mocks.aiSegmentBlock.mockResolvedValue([
      { text: "Hi.", start: 500, end: 501 },
      { text: followUpText, start: 501, end: 3500 },
    ])

    await createDownloader(
      [
        { text: "Hi.", start: 0, end: 500 },
        { text: followUpText, start: 500, end: 3500 },
      ],
      false,
    ).downloader.download()

    expect(mocks.downloadSubtitlesAsSrt).toHaveBeenCalledWith(
      expect.objectContaining({
        subtitles: [
          { text: "zh:Hi.", start: 0, end: 500 },
          { text: `zh:${followUpText}`, start: 500, end: 3500 },
        ],
      }),
    )
  })

  it("continues without a summary when summary generation fails", async () => {
    mocks.fetchSubtitlesSummary.mockRejectedValue(new Error("Summary failed"))
    await createDownloader(lines(1)).downloader.download()

    expect(mocks.translateSubtitleGroup).toHaveBeenCalledWith(
      expect.objectContaining({
        videoContext: expect.objectContaining({ summary: null }),
      }),
    )
    expect(mocks.downloadSubtitlesAsSrt).toHaveBeenCalled()
  })

  it("clears completion state when disposed", async () => {
    vi.useFakeTimers()
    const { downloader } = createDownloader(lines(1))

    await downloader.download()
    expect(status().phase).toBe(TranslatedDownloadPhase.Complete)
    downloader.dispose()
    await vi.runAllTimersAsync()

    expect(status()).toEqual({ phase: TranslatedDownloadPhase.Idle, progress: null })
  })
})
