import type { ProviderConfig } from "@/types/config/provider"
import type { MatchedTerm } from "@/utils/glossary/types"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { BATCH_SEPARATOR } from "@/utils/constants/prompt"
import {
  DEFAULT_PROVIDER_CONFIG,
  buildProviderConfigFromPreset,
  getProviderPreset,
} from "@/utils/constants/providers"

const onMessageMock = vi.fn<(...args: any[]) => any>()
const ensureInitializedConfigMock = vi.fn<(...args: any[]) => any>()
const executeTranslateMock = vi.fn<(...args: any[]) => any>()
const generateArticleSummaryMock = vi.fn<(...args: any[]) => any>()
const generateTextForProviderRefMock = vi.fn<(...args: any[]) => any>()
const putBatchRequestRecordMock = vi.fn<(...args: any[]) => any>()
const articleSummaryCacheGetMock = vi.fn<(...args: any[]) => any>()
const articleSummaryCachePutMock = vi.fn<(...args: any[]) => any>()
const translationCacheGetMock = vi.fn<(...args: any[]) => any>()
const translationCachePutMock = vi.fn<(...args: any[]) => any>()
const translationCacheDeleteMock = vi.fn<(...args: any[]) => any>()
const runStreamTextInBackgroundMock = vi.fn<(...args: any[]) => any>()
const getTranslatePromptMock = vi.fn<(...args: any[]) => any>()
const aiTranslateSubtitleGroupMock = vi.fn<(...args: any[]) => any>()
const sendMessageMock = vi.fn<(...args: any[]) => any>()

vi.mock("@/utils/message", () => ({
  onMessage: onMessageMock,
  sendMessage: sendMessageMock,
}))

vi.mock("@/utils/host/translate/api/ai-group", () => ({
  aiTranslateSubtitleGroup: aiTranslateSubtitleGroupMock,
}))

vi.mock("../config", () => ({
  ensureInitializedConfig: ensureInitializedConfigMock,
}))

vi.mock("@/utils/host/translate/execute-translate", () => ({
  executeTranslate: executeTranslateMock,
}))

vi.mock("@/utils/content/summary", () => ({
  generateArticleSummary: generateArticleSummaryMock,
}))

vi.mock("@/utils/batch-request-record", () => ({
  putBatchRequestRecord: putBatchRequestRecordMock,
}))

vi.mock("@/utils/db/dexie/db", () => ({
  db: {
    articleSummaryCache: {
      get: articleSummaryCacheGetMock,
      put: articleSummaryCachePutMock,
    },
    translationCache: {
      delete: translationCacheDeleteMock,
      get: translationCacheGetMock,
      put: translationCachePutMock,
    },
  },
}))

vi.mock("../background-stream", () => ({
  runStreamTextInBackground: runStreamTextInBackgroundMock,
  generateTextForProviderRef: generateTextForProviderRefMock,
}))

// Partial: the subtitles prompt builder pulls resolvePromptReplacementValue
// from this module, and the batch path runs the real builder.
vi.mock("@/utils/prompts/translate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/prompts/translate")>()),
  getTranslatePrompt: getTranslatePromptMock,
}))

function getRegisteredMessageHandler(name: string) {
  const registration = onMessageMock.mock.calls.find((call) => call[0] === name)
  if (!registration) {
    throw new Error(`Message handler not registered: ${name}`)
  }
  const handler: unknown = registration[1]
  if (typeof handler !== "function") {
    throw new Error(`Registered message handler is not callable: ${name}`)
  }

  return async (message: {
    data: Record<string, unknown>
    sender?: { tab?: { id?: number } }
  }): Promise<unknown> => await handler(message)
}

function localProviderRef(config: ProviderConfig) {
  return { kind: "local" as const, config }
}

const llmProvider: ProviderConfig = {
  id: "openai-compatible-default",
  name: "OpenAI",
  provider: "openai-compatible",
  enabled: true,
  apiKey: "sk-test",
  baseURL: "https://api.example.com/v1",
  model: { model: "use-custom-model", isCustomModel: true, customModel: "gpt-5-mini" },
}

/**
 * Settles `pending` under fake timers, fast-forwarding through the queues' retry
 * backoff (1 s, 2 s, 4 s…) instead of sleeping it out. Steps in small increments
 * so timers armed after a real async hop (hashing, mocked promises) still fire.
 */
async function fastForward<T>(pending: Promise<T>): Promise<T> {
  const settled = pending.then(
    () => true,
    () => true,
  )
  while (!(await Promise.race([settled, Promise.resolve(false)]))) {
    await vi.advanceTimersByTimeAsync(250)
  }
  return pending
}

describe("translation queue helpers", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()

    ensureInitializedConfigMock.mockResolvedValue({
      ...DEFAULT_CONFIG,
      pageTranslation: {
        ...DEFAULT_CONFIG.pageTranslation,
        enableAIContentAware: true,
      },
      videoSubtitles: {
        ...DEFAULT_CONFIG.videoSubtitles,
        providerId: llmProvider.id,
        requestQueueConfig: {
          rate: 10,
          capacity: 10,
          timeoutMs: 20_000,
        },
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 1,
        },
      },
    })

    executeTranslateMock.mockResolvedValue("translated subtitle")
    sendMessageMock.mockResolvedValue(undefined)
    generateArticleSummaryMock.mockResolvedValue("Generated summary")
    putBatchRequestRecordMock.mockResolvedValue(undefined)
    articleSummaryCacheGetMock.mockResolvedValue(undefined)
    articleSummaryCachePutMock.mockResolvedValue(undefined)
    translationCacheGetMock.mockResolvedValue(undefined)
    translationCachePutMock.mockResolvedValue(undefined)
    translationCacheDeleteMock.mockResolvedValue(undefined)
    runStreamTextInBackgroundMock.mockResolvedValue({
      output: "hosted translation",
      thinking: { status: "complete", text: "" },
    })
    getTranslatePromptMock.mockResolvedValue({
      systemPrompt: "Translate accurately",
      prompt: "Source text",
    })
  })

  it("routes every provider this build has through the batch queue", async () => {
    const { shouldUseBatchQueue } = await import("../translation-queues")

    // Every provider is an LLM, and an LLM can take a whole batch in one
    // request; there is no per-cue machine service left to send one item at a time.
    for (const provider of [
      ...Object.values(DEFAULT_PROVIDER_CONFIG),
      buildProviderConfigFromPreset(getProviderPreset("ollama")!),
    ]) {
      expect(shouldUseBatchQueue(provider)).toBe(true)
      expect(shouldUseBatchQueue(localProviderRef(provider))).toBe(true)
    }
  }, 15_000)

  it("registers translation handlers before queue configuration resolves", async () => {
    let resolveConfig!: (config: typeof DEFAULT_CONFIG) => void
    const configPromise = new Promise<typeof DEFAULT_CONFIG>((resolve) => {
      resolveConfig = resolve
    })
    ensureInitializedConfigMock.mockReturnValue(configPromise)
    const { setupPageTranslationHandlers } = await import("../page-translation")
    const { setupSubtitlesTranslationHandlers } = await import("../subtitles-translation")

    setupPageTranslationHandlers()
    setupSubtitlesTranslationHandlers()

    expect(onMessageMock.mock.calls.map(([name]) => name)).toEqual([
      "enqueueTranslateRequest",
      "getOrGenerateWebPageSummary",
      "cancelPageTranslationRequests",
      "translateSubtitleGroup",
      "getSubtitlesSummary",
    ])
    resolveConfig(DEFAULT_CONFIG)
  })

  it("never names a call for a request on the user's own provider", async () => {
    vi.useFakeTimers()
    executeTranslateMock.mockRejectedValue(new Error("Invalid API key"))

    const { setupPageTranslationHandlers } = await import("../page-translation")
    setupPageTranslationHandlers()
    const handler = getRegisteredMessageHandler("enqueueTranslateRequest")
    const caught = await fastForward(
      handler({
        data: {
          text: "hello",
          langConfig: DEFAULT_CONFIG.language,
          providerRef: localProviderRef(llmProvider),
          scheduleAt: Date.now(),
          hash: "byok-failure-hash",
        },
      }),
    ).catch((error: unknown) => error)

    expect((caught as Error).message).toBe("Invalid API key")
    expect(caught).not.toHaveProperty("builtInAiRequestId")
  }, 10_000)

  it("keeps request-local marker zero isolated across LLM batch items", async () => {
    ensureInitializedConfigMock.mockResolvedValue({
      ...DEFAULT_CONFIG,
      pageTranslation: {
        ...DEFAULT_CONFIG.pageTranslation,
        providerId: llmProvider.id,
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 10,
        },
      },
    })
    executeTranslateMock.mockResolvedValueOnce(
      `<span data-rf-attr="0">Bonjour</span>\n\n%%\n\n<a data-rf-attr="0">Lire</a>`,
    )

    const { setupPageTranslationHandlers } = await import("../page-translation")
    setupPageTranslationHandlers()
    const handler = getRegisteredMessageHandler("enqueueTranslateRequest")

    const results = await Promise.all([
      handler({
        data: {
          text: `<span data-rf-attr="0">Hello</span>`,
          langConfig: DEFAULT_CONFIG.language,
          providerRef: localProviderRef(llmProvider),
          scheduleAt: Date.now(),
          hash: "marker-batch-one",
          textFormat: "html",
        },
      }),
      handler({
        data: {
          text: `<a data-rf-attr="0">Read</a>`,
          langConfig: DEFAULT_CONFIG.language,
          providerRef: localProviderRef(llmProvider),
          scheduleAt: Date.now(),
          hash: "marker-batch-two",
          textFormat: "html",
        },
      }),
    ])

    expect(results).toEqual([
      `<span data-rf-attr="0">Bonjour</span>`,
      `<a data-rf-attr="0">Lire</a>`,
    ])
    expect(executeTranslateMock).toHaveBeenCalledTimes(1)
    expect(executeTranslateMock).toHaveBeenCalledWith(
      `<span data-rf-attr="0">Hello</span>\n\n%%\n\n<a data-rf-attr="0">Read</a>`,
      DEFAULT_CONFIG.language,
      llmProvider,
      expect.any(Function),
      expect.objectContaining({ isBatch: true }),
    )
  })

  it("coalesces concurrent identical translate requests into one provider call", async () => {
    executeTranslateMock.mockResolvedValue("translated")

    const { setupPageTranslationHandlers } = await import("../page-translation")
    setupPageTranslationHandlers()
    const handler = getRegisteredMessageHandler("enqueueTranslateRequest")

    const makeRequest = () =>
      handler({
        data: {
          text: "hello",
          langConfig: DEFAULT_CONFIG.language,
          providerRef: localProviderRef(llmProvider),
          scheduleAt: Date.now(),
          hash: "same-request-hash",
        },
      })

    // both requests arrive before the first result lands in the translation cache
    const results = await Promise.all([makeRequest(), makeRequest()])

    expect(results).toEqual(["translated", "translated"])
    expect(executeTranslateMock).toHaveBeenCalledTimes(1)
    // the shared item is sent once, not as a two-item batch
    expect(executeTranslateMock.mock.calls[0]![0]).toBe("hello")
  })

  it("returns a cached LLM translation without calling the provider", async () => {
    translationCacheGetMock.mockResolvedValueOnce({
      key: "llm-cache-hit",
      translation: "cached translation",
    })
    const { setupPageTranslationHandlers } = await import("../page-translation")
    setupPageTranslationHandlers()
    const handler = getRegisteredMessageHandler("enqueueTranslateRequest")

    await expect(
      handler({
        data: {
          text: "hello",
          langConfig: DEFAULT_CONFIG.language,
          providerRef: localProviderRef(llmProvider),
          scheduleAt: Date.now(),
          hash: "llm-cache-hit",
        },
      }),
    ).resolves.toBe("cached translation")

    expect(executeTranslateMock).not.toHaveBeenCalled()
    expect(translationCachePutMock).not.toHaveBeenCalled()
  })

  it("answers a subtitle group in the background and pushes each line to its tab", async () => {
    aiTranslateSubtitleGroupMock.mockImplementation(
      async (_provider: unknown, _prompts: unknown, _ids: unknown, options: any) => {
        const items = [{ id: 1, text: "你好" }]
        options.onItems(items)
        return items
      },
    )
    const { setupSubtitlesTranslationHandlers } = await import("../subtitles-translation")
    setupSubtitlesTranslationHandlers()

    const handler = getRegisteredMessageHandler("translateSubtitleGroup")
    const result = await handler({
      data: {
        requestId: "group-request-1",
        cues: [{ id: 1, text: "hello", start: 0, end: 1000 }],
        langConfig: DEFAULT_CONFIG.language,
        providerRef: { kind: "local" as const, config: llmProvider },
        previousContext: [],
        scheduleAt: Date.now(),
        webTitle: "Video title",
        webDescription: "Video description",
        summary: "Ready summary",
      },
      sender: { tab: { id: 5 } },
    })

    expect(result).toEqual([{ id: 1, text: "你好" }])
    // The summary the tab already has goes into the prompt; none is generated here.
    expect(generateArticleSummaryMock).not.toHaveBeenCalled()
    expect(generateTextForProviderRefMock).not.toHaveBeenCalled()
    // Each line reaches the tab as it settles, before the group's answer does.
    expect(sendMessageMock).toHaveBeenCalledWith(
      "subtitleGroupItems",
      { requestId: "group-request-1", items: [{ id: 1, text: "你好" }] },
      5,
    )
  })

  it("passes webpage context through the translation queue without generating a new summary", async () => {
    const { setupPageTranslationHandlers } = await import("../page-translation")
    setupPageTranslationHandlers()

    const handler = getRegisteredMessageHandler("enqueueTranslateRequest")
    const result = await handler({
      data: {
        text: "hello",
        langConfig: DEFAULT_CONFIG.language,
        providerRef: localProviderRef(llmProvider),
        scheduleAt: Date.now(),
        hash: "webpage-hash",
        webTitle: "Page title",
        webDescription: "Page description",
        webContent: "Page body",
        webSummary: "Ready summary",
      },
    })

    expect(result).toBe("translated subtitle")
    expect(generateArticleSummaryMock).not.toHaveBeenCalled()
    expect(executeTranslateMock).toHaveBeenCalledWith(
      "hello",
      DEFAULT_CONFIG.language,
      llmProvider,
      expect.any(Function),
      expect.objectContaining({
        context: {
          webTitle: "Page title",
          webDescription: "Page description",
          webContent: "Page body",
          webSummary: "Ready summary",
        },
      }),
    )
  })

  // Cached values are already decoded once by executeTranslate; a second decode
  // would corrupt legitimate entity mentions ("Tom &amp; Jerry" -> "Tom & Jerry").
  // The fixtures below intentionally contain semicolon-terminated entities so a
  // re-introduced decode call fails these tests.
  it("bypasses a cached value and replaces the same key after forced translation succeeds", async () => {
    translationCacheGetMock.mockResolvedValue({
      key: "webpage-hash",
      translation: "stale translation",
    })
    executeTranslateMock.mockResolvedValue("fresh translation")

    const { setupPageTranslationHandlers } = await import("../page-translation")
    setupPageTranslationHandlers()
    const handler = getRegisteredMessageHandler("enqueueTranslateRequest")

    await expect(
      handler({
        data: {
          text: "hello",
          langConfig: DEFAULT_CONFIG.language,
          providerRef: localProviderRef(llmProvider),
          scheduleAt: Date.now(),
          hash: "webpage-hash",
          forceRetranslation: true,
        },
      }),
    ).resolves.toBe("fresh translation")

    expect(translationCacheGetMock).not.toHaveBeenCalled()
    expect(executeTranslateMock).toHaveBeenCalledTimes(1)
    expect(translationCachePutMock).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "webpage-hash",
        translation: "fresh translation",
      }),
    )
  })

  it("preserves the previous cache entry when forced translation fails", async () => {
    vi.useFakeTimers()
    translationCacheGetMock.mockResolvedValue({
      key: "webpage-hash",
      translation: "still usable",
    })
    executeTranslateMock.mockReset().mockRejectedValue(new Error("provider unavailable"))

    const { setupPageTranslationHandlers } = await import("../page-translation")
    setupPageTranslationHandlers()
    const handler = getRegisteredMessageHandler("enqueueTranslateRequest")

    await expect(
      fastForward(
        handler({
          data: {
            text: "hello",
            langConfig: DEFAULT_CONFIG.language,
            providerRef: localProviderRef(llmProvider),
            scheduleAt: Date.now(),
            hash: "webpage-hash",
            forceRetranslation: true,
          },
        }),
      ),
    ).rejects.toThrow("provider unavailable")

    expect(translationCacheGetMock).not.toHaveBeenCalled()
    expect(translationCacheDeleteMock).not.toHaveBeenCalled()
    expect(translationCachePutMock).not.toHaveBeenCalled()
  })

  it("exposes webpage summary generation as a separate background handler", async () => {
    const { setupPageTranslationHandlers } = await import("../page-translation")
    setupPageTranslationHandlers()

    const handler = getRegisteredMessageHandler("getOrGenerateWebPageSummary")
    const result = await handler({
      data: {
        webTitle: "Page title",
        webContent: "page body",
        providerRef: { kind: "local" as const, config: llmProvider },
      },
    })

    expect(result).toBe("Generated summary")
    expect(generateArticleSummaryMock).toHaveBeenCalledWith(
      "Page title",
      "page body",
      { providerRef: { kind: "local", config: llmProvider } },
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      }),
    )
  })

  it("exposes subtitle summary generation as a separate background handler", async () => {
    const { setupSubtitlesTranslationHandlers } = await import("../subtitles-translation")
    setupSubtitlesTranslationHandlers()

    const handler = getRegisteredMessageHandler("getSubtitlesSummary")
    const result = await handler({
      data: {
        videoTitle: "Video title",
        subtitlesContext: "subtitle transcript",
        providerRef: { kind: "local" as const, config: llmProvider },
      },
    })

    expect(result).toBe("Generated summary")
    expect(generateArticleSummaryMock).toHaveBeenCalledWith(
      "Video title",
      "subtitle transcript",
      { providerRef: { kind: "local", config: llmProvider } },
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      }),
    )
  })

  it("returns null for invalid subtitle summary requests", async () => {
    const { setupSubtitlesTranslationHandlers } = await import("../subtitles-translation")
    setupSubtitlesTranslationHandlers()

    const handler = getRegisteredMessageHandler("getSubtitlesSummary")
    const result = await handler({
      data: {
        videoTitle: "",
        subtitlesContext: "subtitle transcript",
        providerRef: { kind: "local" as const, config: llmProvider },
      },
    })

    expect(result).toBeNull()
    expect(generateArticleSummaryMock).not.toHaveBeenCalled()
  })

  it("returns null when subtitle summary generation has no result", async () => {
    generateArticleSummaryMock.mockResolvedValue(null)

    const { setupSubtitlesTranslationHandlers } = await import("../subtitles-translation")
    setupSubtitlesTranslationHandlers()

    const handler = getRegisteredMessageHandler("getSubtitlesSummary")
    const result = await handler({
      data: {
        videoTitle: "Video title",
        subtitlesContext: "subtitle transcript",
        providerRef: { kind: "local" as const, config: llmProvider },
      },
    })

    expect(result).toBeNull()
  })

  it("deduplicates concurrent subtitle summary generation requests", async () => {
    let resolveSummary: ((summary: string) => void) | undefined
    generateArticleSummaryMock.mockImplementation(
      () =>
        new Promise((resolve: (summary: string) => void) => {
          resolveSummary = resolve
        }),
    )

    const { setupSubtitlesTranslationHandlers } = await import("../subtitles-translation")
    setupSubtitlesTranslationHandlers()

    const handler = getRegisteredMessageHandler("getSubtitlesSummary")
    const firstRequest = handler({
      data: {
        videoTitle: "Video title",
        subtitlesContext: "subtitle transcript",
        providerRef: { kind: "local" as const, config: llmProvider },
      },
    })
    const secondRequest = handler({
      data: {
        videoTitle: "Video title",
        subtitlesContext: "subtitle transcript",
        providerRef: { kind: "local" as const, config: llmProvider },
      },
    })

    // The handler chain awaits queue init + cache lookups before the summary
    // thunk runs; poll until the mock's resolver is captured.
    for (let i = 0; i < 100; i++) {
      if (resolveSummary) break
      await Promise.resolve()
    }
    resolveSummary!("Generated summary")

    await expect(Promise.all([firstRequest, secondRequest])).resolves.toEqual([
      "Generated summary",
      "Generated summary",
    ])
    expect(generateArticleSummaryMock).toHaveBeenCalledTimes(1)
  })

  describe("batch glossary term merge", () => {
    // Never reached on the local-provider path (executeTranslate is mocked);
    // present only to satisfy executeBatchTranslation's signature.
    const promptResolver = async () => ({
      systemPrompt: "Translate accurately",
      prompt: "Source text",
    })

    function glossaryTerm(matchKey: string, target: string): MatchedTerm {
      return { matchKey, source: matchKey, target, keepOriginal: target === "" }
    }

    function batchMember(
      text: string,
      glossary: { terms?: readonly MatchedTerm[]; revision?: number } = {},
    ) {
      return {
        provider: localProviderRef(llmProvider),
        text,
        langConfig: DEFAULT_CONFIG.language,
        hash: `glossary-merge-${text}`,
        scheduleAt: Date.now(),
        glossaryTerms: glossary.terms,
        glossaryRevision: glossary.revision,
      }
    }

    /** The terms the batch actually sent, as executeBatchTranslation merged them. */
    async function mergedTermsFor(dataList: ReturnType<typeof batchMember>[]) {
      const { executeBatchTranslation } = await import("../translation-queues")
      await executeBatchTranslation(dataList, promptResolver)
      const options = executeTranslateMock.mock.calls.at(-1)![4] as {
        glossaryTerms?: readonly MatchedTerm[]
      }
      return options.glossaryTerms
    }

    it("settles a matchKey collision by the higher revision, whichever order it arrives in", async () => {
      const oldWording = glossaryTerm("api", "接口")
      const newWording = glossaryTerm("api", "API 接口")

      // Members race through prompt rendering, so dataList order is a coin
      // flip: the same revision has to win from either end.
      await expect(
        mergedTermsFor([
          batchMember("newer first", { terms: [newWording], revision: 7 }),
          batchMember("older second", { terms: [oldWording], revision: 3 }),
        ]),
      ).resolves.toEqual([newWording])

      await expect(
        mergedTermsFor([
          batchMember("older first", { terms: [oldWording], revision: 3 }),
          batchMember("newer second", { terms: [newWording], revision: 7 }),
        ]),
      ).resolves.toEqual([newWording])
    })

    it("never lets a member with no revision displace one that has a revision", async () => {
      const revisioned = glossaryTerm("api", "API 接口")
      // A sender that predates the field — an old content script still live
      // across an update — cannot say how fresh its terms are.
      const unversioned = glossaryTerm("api", "接口")

      await expect(
        mergedTermsFor([
          batchMember("unversioned first", { terms: [unversioned] }),
          batchMember("revisioned second", { terms: [revisioned], revision: 5 }),
        ]),
      ).resolves.toEqual([revisioned])

      await expect(
        mergedTermsFor([
          batchMember("revisioned first", { terms: [revisioned], revision: 5 }),
          batchMember("unversioned second", { terms: [unversioned] }),
        ]),
      ).resolves.toEqual([revisioned])
    })

    it("drops a term two members disagree on at the same revision", async () => {
      // One glossary state cannot hold two wordings for one key, so equal
      // revisions carrying different ones means the stamp is untrustworthy for
      // that key. Sending nothing costs the wording once; guessing sends the
      // wrong one half the time and then caches it.
      const oneWording = glossaryTerm("api", "接口")
      const otherWording = glossaryTerm("api", "API 接口")
      const untouched = glossaryTerm("queue", "队列")

      await expect(
        mergedTermsFor([
          batchMember("first", { terms: [oneWording, untouched], revision: 4 }),
          batchMember("second", { terms: [otherWording], revision: 4 }),
        ]),
      ).resolves.toEqual([untouched])
    })

    it("keeps a term both members agree on at the same revision", async () => {
      // The overwhelmingly normal case: two paragraphs matched the same term
      // against the same compiled matcher.
      const api = glossaryTerm("api", "接口")

      await expect(
        mergedTermsFor([
          batchMember("first", { terms: [api], revision: 4 }),
          batchMember("second", { terms: [glossaryTerm("api", "接口")], revision: 4 }),
        ]),
      ).resolves.toEqual([api])
    })

    it("lets a strictly newer revision settle a key an earlier tie left unresolvable", async () => {
      const oneWording = glossaryTerm("api", "接口")
      const otherWording = glossaryTerm("api", "API 接口")
      const newest = glossaryTerm("api", "应用接口")

      // The tie must not survive a member that can actually answer, in either
      // order relative to it.
      await expect(
        mergedTermsFor([
          batchMember("tie a", { terms: [oneWording], revision: 4 }),
          batchMember("tie b", { terms: [otherWording], revision: 4 }),
          batchMember("newest", { terms: [newest], revision: 9 }),
        ]),
      ).resolves.toEqual([newest])

      await expect(
        mergedTermsFor([
          batchMember("newest", { terms: [newest], revision: 9 }),
          batchMember("tie a", { terms: [oneWording], revision: 4 }),
          batchMember("tie b", { terms: [otherWording], revision: 4 }),
        ]),
      ).resolves.toEqual([newest])
    })

    it("unions terms from different members when nothing collides", async () => {
      const api = glossaryTerm("api", "接口")
      const queue = glossaryTerm("queue", "队列")

      await expect(
        mergedTermsFor([
          batchMember("first", { terms: [queue], revision: 2 }),
          batchMember("second", { terms: [api], revision: 9 }),
        ]),
      ).resolves.toEqual([api, queue])
    })

    it("returns undefined when no member resolved terms, so the prompt resolver can", async () => {
      await expect(
        mergedTermsFor([batchMember("first"), batchMember("second")]),
      ).resolves.toBeUndefined()
    })

    it("returns an empty list when any member resolved nothing, suppressing that fallback", async () => {
      await expect(
        mergedTermsFor([batchMember("first"), batchMember("second", { terms: [], revision: 4 })]),
      ).resolves.toEqual([])
    })
  })

  describe("glossary terms on the individual fallback", () => {
    it("sends each item's own terms when a batch exhausts its retries", async () => {
      vi.useFakeTimers()
      ensureInitializedConfigMock.mockResolvedValue({
        ...DEFAULT_CONFIG,
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          providerId: llmProvider.id,
          requestQueueConfig: { rate: 10, capacity: 10, timeoutMs: 20_000 },
          batchQueueConfig: { maxCharactersPerBatch: 1000, maxItemsPerBatch: 10 },
        },
      })

      const apiTerm: MatchedTerm = {
        matchKey: "api",
        source: "api",
        target: "接口",
        keepOriginal: false,
      }
      const queueTerm: MatchedTerm = {
        matchKey: "queue",
        source: "queue",
        target: "队列",
        keepOriginal: false,
      }

      // One segment back for a two-item batch is a BatchCountMismatchError,
      // the only failure BatchQueue retries and then falls back on.
      executeTranslateMock.mockImplementation(async (text: string) =>
        text.includes(BATCH_SEPARATOR) ? "single segment" : `translated ${text}`,
      )

      const { setupPageTranslationHandlers } = await import("../page-translation")
      setupPageTranslationHandlers()
      const handler = getRegisteredMessageHandler("enqueueTranslateRequest")

      const results = await fastForward(
        Promise.all([
          handler({
            data: {
              text: "alpha",
              langConfig: DEFAULT_CONFIG.language,
              providerRef: localProviderRef(llmProvider),
              scheduleAt: Date.now(),
              hash: "fallback-glossary-one",
              glossaryTerms: [apiTerm],
              glossaryRevision: 4,
            },
          }),
          handler({
            data: {
              text: "beta",
              langConfig: DEFAULT_CONFIG.language,
              providerRef: localProviderRef(llmProvider),
              scheduleAt: Date.now(),
              hash: "fallback-glossary-two",
              glossaryTerms: [queueTerm],
              glossaryRevision: 4,
            },
          }),
        ]),
      )

      expect(results).toEqual(["translated alpha", "translated beta"])

      const optionsFor = (text: string) =>
        executeTranslateMock.mock.calls.find(([sent]) => sent === text)![4] as {
          isBatch?: boolean
          glossaryTerms?: readonly MatchedTerm[]
        }

      // The batch that failed carried the union...
      const batchOptions = executeTranslateMock.mock.calls
        .filter(([sent]) => String(sent).includes(BATCH_SEPARATOR))
        .at(-1)![4]
      expect(batchOptions).toMatchObject({ isBatch: true, glossaryTerms: [apiTerm, queueTerm] })

      // ...each fallback request carries only its own item's terms. Dropping
      // them here would cache a glossary-less translation under a hash taken
      // over a prompt that had the terms in it.
      expect(optionsFor("alpha").glossaryTerms).toEqual([apiTerm])
      expect(optionsFor("beta").glossaryTerms).toEqual([queueTerm])
      expect(optionsFor("alpha").isBatch).toBeUndefined()
    })
  })

  // The merge above runs BELOW the batch key, so it can only ever see members
  // the key already agreed to put together. These go through the real
  // `enqueueTranslateRequest` handler so the BatchQueue actually applies
  // `getBatchKey`.
  describe("glossary revision in the batch key", () => {
    const apiTerm: MatchedTerm = {
      matchKey: "api",
      source: "api",
      target: "接口",
      keepOriginal: false,
    }

    const queueTerm: MatchedTerm = {
      matchKey: "queue",
      source: "queue",
      target: "队列",
      keepOriginal: false,
    }

    // Byte-identical on every member, so `context` — the only other per-page
    // component of the key — cannot be what separates them.
    const pageContext = {
      webTitle: "Page title",
      webDescription: "Page description",
      webContent: "Page body",
    }

    const JOINED = `\n\n${BATCH_SEPARATOR}\n\n`

    /** Room for every member of these tests in one batch, so a split is the key's doing. */
    function useBatchingConfig() {
      ensureInitializedConfigMock.mockResolvedValue({
        ...DEFAULT_CONFIG,
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          providerId: llmProvider.id,
          requestQueueConfig: { rate: 10, capacity: 10, timeoutMs: 20_000 },
          batchQueueConfig: { maxCharactersPerBatch: 1000, maxItemsPerBatch: 10 },
        },
      })

      // Echo one segment per segment received. A batch that came back with the
      // wrong count would retry and then fall back to individual requests,
      // which would inflate the call count these tests read.
      executeTranslateMock.mockImplementation(async (text: string) =>
        text
          .split(JOINED)
          .map((segment) => `translated ${segment}`)
          .join(JOINED),
      )
    }

    async function startHandler() {
      const { setupPageTranslationHandlers } = await import("../page-translation")
      setupPageTranslationHandlers()
      return getRegisteredMessageHandler("enqueueTranslateRequest")
    }

    function enqueue(
      handler: ReturnType<typeof getRegisteredMessageHandler>,
      text: string,
      glossary: { terms?: readonly MatchedTerm[]; revision?: number } = {},
    ) {
      return handler({
        data: {
          ...pageContext,
          text,
          langConfig: DEFAULT_CONFIG.language,
          providerRef: localProviderRef(llmProvider),
          scheduleAt: Date.now(),
          // Distinct per member: the dedup key is the hash, and two members
          // sharing one would collapse into a single task before any batching.
          hash: `revision-key-${text}`,
          glossaryTerms: glossary.terms,
          glossaryRevision: glossary.revision,
        },
      })
    }

    /** What each model call was asked to translate, in call order. */
    const sentTexts = () => executeTranslateMock.mock.calls.map(([text]) => text as string)

    const optionsFor = (text: string) =>
      executeTranslateMock.mock.calls.find(([sent]) => sent === text)![4] as {
        isBatch?: boolean
        glossaryTerms?: readonly MatchedTerm[]
      }

    it("splits the batch when one member's term list was emptied mid-page", async () => {
      useBatchingConfig()
      const handler = await startHandler()

      // Both texts contain the term, and the context is identical, so without
      // the revision in the key these are one batch. B was resolved after the
      // user deleted the term: an EMPTY list at a NEWER revision. Absence is
      // not a vote in `mergeBatchGlossaryTerms` — it cannot out-vote A — so a
      // shared batch would apply the deleted wording to B's text and cache the
      // result under a hash built with no terms at all, the same hash a
      // re-translation computes, so nothing would ever evict it.
      await expect(
        Promise.all([
          enqueue(handler, "the api is fast", { terms: [apiTerm], revision: 3 }),
          enqueue(handler, "the api is slow", { terms: [], revision: 4 }),
        ]),
      ).resolves.toEqual(["translated the api is fast", "translated the api is slow"])

      expect(sentTexts()).toHaveLength(2)
      expect(sentTexts()).toEqual(expect.arrayContaining(["the api is fast", "the api is slow"]))
      // Two calls could also mean the batch failed and fell back per item; these
      // are two batches of one, each still on the batch path.
      expect(optionsFor("the api is fast")).toMatchObject({
        isBatch: true,
        glossaryTerms: [apiTerm],
      })
      // The removal survives as a removal, which is the whole point.
      expect(optionsFor("the api is slow")).toMatchObject({ isBatch: true, glossaryTerms: [] })
    }, 15_000)

    it("splits the batch when a member carries no revision because the feature was switched off", async () => {
      useBatchingConfig()
      const handler = await startHandler()

      // Switching the glossary off mid-page bumps NO revision: the resolver
      // returns {terms: [], revision: 0}. Revision 0 loses every comparison in
      // `mergeBatchGlossaryTerms`, so no merge rule can reach this case — it is
      // the batch key or nothing.
      await expect(
        Promise.all([
          enqueue(handler, "the api is fast", { terms: [apiTerm], revision: 3 }),
          enqueue(handler, "the api is slow", { terms: [], revision: 0 }),
        ]),
      ).resolves.toEqual(["translated the api is fast", "translated the api is slow"])

      expect(sentTexts()).toHaveLength(2)
      expect(sentTexts()).toEqual(expect.arrayContaining(["the api is fast", "the api is slow"]))
      expect(optionsFor("the api is fast")).toMatchObject({
        isBatch: true,
        glossaryTerms: [apiTerm],
      })
      expect(optionsFor("the api is slow")).toMatchObject({ isBatch: true, glossaryTerms: [] })
    }, 15_000)

    it("still batches every paragraph of a page together at one revision", async () => {
      useBatchingConfig()
      const handler = await startHandler()

      // The steady state: the revision is one global counter, so every
      // paragraph of a page carries the same value and the component is inert.
      // If this ever splits, batching is off for everyone using a glossary.
      //
      // The four term LISTS deliberately all differ, because that is the
      // regression this guards: real paragraphs each match a different subset,
      // so anyone who puts the term list back into `getBatchKey` would give
      // every paragraph its own batch. Four identical lists could not see that.
      const members = [
        { text: "first para", terms: [apiTerm] },
        { text: "second para", terms: [] },
        { text: "third para", terms: [apiTerm, queueTerm] },
        { text: "fourth para", terms: [queueTerm] },
      ]
      await expect(
        Promise.all(
          members.map((member) =>
            enqueue(handler, member.text, { terms: member.terms, revision: 4 }),
          ),
        ),
      ).resolves.toEqual(members.map((member) => `translated ${member.text}`))

      expect(sentTexts()).toEqual([members.map((member) => member.text).join(JOINED)])
    }, 15_000)

    it("still batches paragraphs that carry no revision at all", async () => {
      useBatchingConfig()
      const handler = await startHandler()

      // Everyone not using a glossary, plus any content script that predates
      // the field. The mixture is the point: `?? 0` is only load-bearing when an
      // explicit 0 sits beside an absent one — an old content script alongside a
      // new one with the glossary switched off, on one page. Four absent values
      // would fold onto one key with or without it.
      const members = [
        { text: "first para", glossary: {} },
        { text: "second para", glossary: { revision: 0 } },
        { text: "third para", glossary: {} },
        { text: "fourth para", glossary: { terms: [], revision: 0 } },
      ]
      await expect(
        Promise.all(members.map((member) => enqueue(handler, member.text, member.glossary))),
      ).resolves.toEqual(members.map((member) => `translated ${member.text}`))

      expect(sentTexts()).toEqual([members.map((member) => member.text).join(JOINED)])
    }, 15_000)
  })

  describe("request timeout", () => {
    function configWithTimeout(timeoutMs: number) {
      return {
        ...DEFAULT_CONFIG,
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          providerId: llmProvider.id,
          requestQueueConfig: { ...DEFAULT_CONFIG.pageTranslation.requestQueueConfig, timeoutMs },
        },
      }
    }

    /** Provider calls that never answer, each recording when it started and was aborted. */
    function hangProviderCalls() {
      const attempts: { startedAt: number; abortedAt?: number }[] = []
      executeTranslateMock.mockImplementation(
        (_text: string, _lang: unknown, _provider: unknown, _prompt: unknown, options) => {
          const attempt: { startedAt: number; abortedAt?: number } = { startedAt: Date.now() }
          attempts.push(attempt)
          ;(options as { signal?: AbortSignal } | undefined)?.signal?.addEventListener(
            "abort",
            () => {
              attempt.abortedAt = Date.now()
            },
          )
          return new Promise(() => {})
        },
      )
      return attempts
    }

    async function waitForAbort(attempts: { abortedAt?: number }[], index = 0) {
      for (let step = 0; step < 2_000 && attempts[index]?.abortedAt === undefined; step++) {
        await vi.advanceTimersByTimeAsync(250)
      }
      const attempt = attempts[index]!
      expect(attempt.abortedAt).toBeDefined()
      return attempt as { startedAt: number; abortedAt: number }
    }

    function sendPageRequest(providerRef: unknown, text: string, hash: string) {
      const request = getRegisteredMessageHandler("enqueueTranslateRequest")({
        data: {
          text,
          langConfig: DEFAULT_CONFIG.language,
          providerRef,
          scheduleAt: Date.now(),
          hash,
        },
      })
      // Never answered on purpose; each test reads the attempts instead.
      request.catch(() => {})
    }

    async function setupHandlers() {
      const { setupPageTranslationHandlers } = await import("../page-translation")
      setupPageTranslationHandlers()
    }

    it("keeps the old batch timeouts at the 20 s default and shifts them all when raised", async () => {
      const { getBatchExtraTimeoutMs } = await import("../translation-queues")

      for (const characters of [0, 330, 1000, 4000, 6667, 10_000]) {
        // The formula before the setting existed.
        expect(20_000 + getBatchExtraTimeoutMs(characters)).toBe(
          Math.min(20_000 + characters * 15, 120_000),
        )
      }
      expect(60_000 + getBatchExtraTimeoutMs(1000)).toBe(75_000)
      // The 100 s cap is on the batch's extra time, never on the user's timeout.
      expect(60_000 + getBatchExtraTimeoutMs(10_000)).toBe(160_000)
      expect(180_000 + getBatchExtraTimeoutMs(10_000)).toBe(280_000)
    })

    it("gives an AI batch the user's timeout plus its extra time for length", async () => {
      vi.useFakeTimers()
      ensureInitializedConfigMock.mockResolvedValue(configWithTimeout(60_000))
      const attempts = hangProviderCalls()
      await setupHandlers()

      sendPageRequest(localProviderRef(llmProvider), "x".repeat(1000), "timeout-batch")

      const attempt = await waitForAbort(attempts)
      expect(attempt.abortedAt - attempt.startedAt).toBe(60_000 + 1000 * 15)
    })

    it("applies a changed timeout to the running queue without a restart", async () => {
      vi.useFakeTimers()
      ensureInitializedConfigMock.mockResolvedValue(configWithTimeout(20_000))
      const attempts = hangProviderCalls()
      const { fakeBrowser } = await import("wxt/testing/fake-browser")
      const { CONFIG_STORAGE_KEY } = await import("@/utils/constants/config")
      await setupHandlers()

      sendPageRequest(localProviderRef(llmProvider), "first", "timeout-before")
      const before = await waitForAbort(attempts)
      expect(before.abortedAt - before.startedAt).toBe(20_000 + 5 * 15)

      // What the options page does: persist, and let the background's watch apply it.
      await fakeBrowser.storage.local.set({ [CONFIG_STORAGE_KEY]: configWithTimeout(90_000) })
      await vi.advanceTimersByTimeAsync(0)

      sendPageRequest(localProviderRef(llmProvider), "second", "timeout-after")
      // The first request keeps retrying alongside, so find the second one's
      // attempt by its text (each provider call records exactly one attempt).
      const callsWithSecond = () =>
        executeTranslateMock.mock.calls.findIndex(([text]) => text === "second")
      for (let step = 0; step < 100 && callsWithSecond() < 0; step++) {
        await vi.advanceTimersByTimeAsync(50)
      }
      const secondIndex = callsWithSecond()
      expect(secondIndex).toBeGreaterThan(-1)
      const after = await waitForAbort(attempts, secondIndex)
      expect(after.abortedAt - after.startedAt).toBe(90_000 + 6 * 15)
    })

    it("gives an AI batch that is already running the changed timeout on its retry", async () => {
      vi.useFakeTimers()
      vi.spyOn(Math, "random").mockReturnValue(0)
      ensureInitializedConfigMock.mockResolvedValue(configWithTimeout(20_000))
      const attempts = hangProviderCalls()
      const { fakeBrowser } = await import("wxt/testing/fake-browser")
      const { CONFIG_STORAGE_KEY } = await import("@/utils/constants/config")
      await setupHandlers()

      sendPageRequest(localProviderRef(llmProvider), "x".repeat(1000), "timeout-batch-live")
      for (let step = 0; step < 100 && attempts.length === 0; step++) {
        await vi.advanceTimersByTimeAsync(50)
      }
      expect(attempts).toHaveLength(1)

      // Raised while the batch's first attempt waits on a slow model.
      await vi.advanceTimersByTimeAsync(10_000)
      await fakeBrowser.storage.local.set({ [CONFIG_STORAGE_KEY]: configWithTimeout(60_000) })

      const first = await waitForAbort(attempts, 0)
      expect(first.abortedAt - first.startedAt).toBe(20_000 + 1000 * 15)
      const retry = await waitForAbort(attempts, 1)
      expect(retry.abortedAt - retry.startedAt).toBe(60_000 + 1000 * 15)
    })
  })
})
