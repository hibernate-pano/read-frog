// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { NO_TRANSLATION_SENTINEL } from "@/utils/constants/prompt"
import { detectLanguage } from "@/utils/content/language"
import { MIN_LENGTH_FOR_SKIP_LANGUAGE_DETECTION } from "@/utils/host/translate/translate-text"
import {
  translateTextForInput,
  translateTextForPage,
  translateTextForPageTitle,
} from "@/utils/host/translate/translate-variants"
import {
  beginPageTranslationSession,
  endPageTranslationSession,
} from "@/utils/host/translate/translation-session"
import { isTranslationCancelledError } from "@/utils/request/cancellation"

// Mock dependencies
vi.mock("@/utils/config/storage", () => ({
  getLocalConfig: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/message", () => ({
  sendMessage: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/prompts/translate", () => ({
  getTranslatePrompt: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/content/language", () => ({
  detectLanguage: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/host/translate/webpage-context", () => ({
  getOrCreateWebPageContext: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/host/translate/webpage-summary", () => ({
  getOrGenerateWebPageSummary: vi.fn<(...args: any[]) => any>(),
}))

let mockSendMessage: any
let mockGetConfigFromStorage: any
let mockGetTranslatePrompt: any
let mockGetOrCreateWebPageContext: any
let mockGetOrGenerateWebPageSummary: any
let mockDetectLanguage: any

describe("translate-text", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    document.title = "Document Title"
    document.body.innerHTML = "<main>Body content</main>"
    mockSendMessage = vi.mocked((await import("@/utils/message")).sendMessage)
    mockGetConfigFromStorage = vi.mocked((await import("@/utils/config/storage")).getLocalConfig)
    mockGetTranslatePrompt = vi.mocked(
      (await import("@/utils/prompts/translate")).getTranslatePrompt,
    )
    mockGetOrCreateWebPageContext = vi.mocked(
      (await import("@/utils/host/translate/webpage-context")).getOrCreateWebPageContext,
    )
    mockGetOrGenerateWebPageSummary = vi.mocked(
      (await import("@/utils/host/translate/webpage-summary")).getOrGenerateWebPageSummary,
    )
    mockDetectLanguage = vi.mocked(detectLanguage)

    // Mock getOrCreateWebPageContext to return stable webpage metadata
    mockGetOrCreateWebPageContext.mockImplementation(() =>
      Promise.resolve({
        url: window.location.href,
        webTitle: document.title,
        webContent: document.body.textContent || "",
      }),
    )
    mockGetOrGenerateWebPageSummary.mockResolvedValue("Generated summary")

    // Mock getConfigFromStorage to return DEFAULT_CONFIG
    mockGetConfigFromStorage.mockResolvedValue(DEFAULT_CONFIG)

    // Mock getTranslatePrompt to return a simple prompt pair
    mockGetTranslatePrompt.mockResolvedValue({
      systemPrompt: "Translate to {{targetLang}}",
      prompt: "{{input}}",
    })
  })

  describe("translateTextForPage", () => {
    it("should send message with correct parameters", async () => {
      mockSendMessage.mockResolvedValue("translated text")

      const result = await translateTextForPage("test text")

      expect(result).toBe("translated text")
      const pageProvider = DEFAULT_CONFIG.providersConfig.find(
        (provider) => provider.id === DEFAULT_CONFIG.pageTranslation.providerId,
      )!
      expect(mockSendMessage).toHaveBeenCalledWith(
        "enqueueTranslateRequest",
        expect.objectContaining({
          text: "test text",
          langConfig: DEFAULT_CONFIG.language,
          providerRef: { kind: "local", config: pageProvider },
          scheduleAt: expect.any(Number),
          // The cache identity is a hash of this request's inputs and the
          // glossary snapshot; two runs of the same request must agree on it.
          hash: expect.stringMatching(/^[\da-f]{64}$/),
          glossaryRevision: 0,
          glossaryTerms: [],
        }),
      )
      // The page's own words ride along with the text; the summary needs AI
      // content awareness, which is off here.
      expect(mockGetOrCreateWebPageContext).toHaveBeenCalledOnce()
      expect(mockGetOrGenerateWebPageSummary).not.toHaveBeenCalled()
    })

    it("forwards an explicit force-retranslation request without changing normal requests", async () => {
      mockSendMessage.mockResolvedValue("translated text")

      await translateTextForPage("hover text", "plain", {
        forceRetranslation: true,
      })
      await translateTextForPage("page text")

      const enqueueCalls = mockSendMessage.mock.calls.filter(
        ([type]: [string]) => type === "enqueueTranslateRequest",
      )
      expect(enqueueCalls).toHaveLength(2)
      expect(enqueueCalls[0][1]).toEqual(expect.objectContaining({ forceRetranslation: true }))
      expect(enqueueCalls[1][1].forceRetranslation).not.toBe(true)
    })

    it("maps a full no-translation sentinel response to an empty string", async () => {
      mockSendMessage.mockResolvedValue(NO_TRANSLATION_SENTINEL)

      const result = await translateTextForPage("test text")

      expect(result).toBe("")
      // One TRANSLATION request; the page also asks for the glossary snapshot.
      expect(
        mockSendMessage.mock.calls.filter(([type]: [string]) => type === "enqueueTranslateRequest"),
      ).toHaveLength(1)
    })

    it("returns a response containing the sentinel inside longer text verbatim", async () => {
      const mixed = `some translation ${NO_TRANSLATION_SENTINEL}`
      mockSendMessage.mockResolvedValue(mixed)

      const result = await translateTextForPage("test text")

      expect(result).toBe(mixed)
    })

    describe("tells the paragraph's diagnosis why the answer is empty", () => {
      function createDiagnosis() {
        return { translated: vi.fn<() => void>(), untranslated: vi.fn<(reason: string) => void>() }
      }

      it.each([
        ["the model says no translation is needed", NO_TRANSLATION_SENTINEL, "noTranslationNeeded"],
        ["the service answers with nothing", "", "emptyResult"],
      ])("when %s", async (_, response, reason) => {
        mockSendMessage.mockResolvedValue(response)
        const diagnosis = createDiagnosis()

        expect(await translateTextForPage("test text", "plain", { diagnosis })).toBe("")
        expect(diagnosis.untranslated).toHaveBeenCalledExactlyOnceWith(reason)
      })

      it("when the text is already in the target language", async () => {
        mockDetectLanguage.mockResolvedValueOnce(DEFAULT_CONFIG.language.targetCode)
        const diagnosis = createDiagnosis()

        await translateTextForPage(
          "这是一个已经使用目标语言写成的较长段落，用于触发翻译前目标语言检测并跳过请求，同时确保文本长度超过检测阈值。",
          "plain",
          { diagnosis },
        )
        expect(diagnosis.untranslated).toHaveBeenCalledExactlyOnceWith("targetLanguage")
      })

      it("and says nothing about a real translation", async () => {
        mockSendMessage.mockResolvedValue("translated text")
        const diagnosis = createDiagnosis()

        await translateTextForPage("test text", "plain", { diagnosis })
        expect(diagnosis.untranslated).not.toHaveBeenCalled()
      })
    })

    it("skips target-language text before sending a translation request by default", async () => {
      mockDetectLanguage.mockResolvedValueOnce(DEFAULT_CONFIG.language.targetCode)

      const targetLanguageText =
        "这是一个已经使用目标语言写成的较长段落，用于触发翻译前目标语言检测并跳过请求，同时确保文本长度超过检测阈值。"
      const result = await translateTextForPage(targetLanguageText)

      expect(result).toBe("")
      expect(mockDetectLanguage).toHaveBeenCalledWith(targetLanguageText, {
        enableLLM: false,
      })
      expect(mockSendMessage).not.toHaveBeenCalled()
    })

    it("sends the translation request when target-language precheck is disabled", async () => {
      const config = {
        ...DEFAULT_CONFIG,
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          page: {
            ...DEFAULT_CONFIG.pageTranslation.page,
            enableTargetLanguageSkip: false,
          },
        },
      }
      mockGetConfigFromStorage.mockResolvedValue(config)
      mockSendMessage.mockResolvedValue("translated text")

      const targetLanguageText =
        "这是一个已经使用目标语言写成的较长段落，但关闭预检测后仍然应该发送翻译请求，同时确保文本长度超过检测阈值。"
      const result = await translateTextForPage(targetLanguageText)

      expect(result).toBe("translated text")
      expect(mockDetectLanguage).not.toHaveBeenCalled()
      expect(mockSendMessage).toHaveBeenCalledWith(
        "enqueueTranslateRequest",
        expect.objectContaining({
          text: targetLanguageText,
        }),
      )
    })

    it("keeps explicit skipLanguages behavior when target-language precheck is disabled", async () => {
      const config = {
        ...DEFAULT_CONFIG,
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          page: {
            ...DEFAULT_CONFIG.pageTranslation.page,
            enableTargetLanguageSkip: false,
            skipLanguages: ["ja"],
          },
        },
      }
      mockGetConfigFromStorage.mockResolvedValue(config)
      mockDetectLanguage.mockResolvedValueOnce("ja")

      const japaneseText =
        "これは日本語で書かれた十分に長い段落で、明示的なスキップ言語の設定によって翻訳前にスキップされます。"
      const result = await translateTextForPage(japaneseText)

      expect(result).toBe("")
      expect(mockDetectLanguage).toHaveBeenCalledWith(japaneseText, {
        minLength: MIN_LENGTH_FOR_SKIP_LANGUAGE_DETECTION,
        enableLLM: false,
      })
      expect(mockSendMessage).not.toHaveBeenCalled()
    })

    // #1881: the session id is captured at pipeline ENTRY, but requests race
    // the awaits below (config, summary). If the user cancels mid-request the
    // request must NOT be dispatched — otherwise it lands unscoped (or after
    // the session's cancel drain) and becomes permanently uncancellable.
    describe("session cancellation gate", () => {
      afterEach(() => {
        endPageTranslationSession()
      })

      it("sends with the captured sessionId while the session stays active", async () => {
        mockSendMessage.mockResolvedValue("translated text")
        const sessionId = beginPageTranslationSession()

        await translateTextForPage("test text")

        expect(mockSendMessage).toHaveBeenCalledWith(
          "enqueueTranslateRequest",
          expect.objectContaining({ sessionId }),
        )
      })

      it("aborts without dispatching when the session ends mid-request", async () => {
        mockSendMessage.mockResolvedValue("translated text")
        beginPageTranslationSession()
        // getLocalConfig is awaited after the session id is captured; ending the
        // session here mimics a user cancel landing mid-request.
        mockGetConfigFromStorage.mockImplementation(async () => {
          endPageTranslationSession()
          return DEFAULT_CONFIG
        })

        let caught: unknown
        try {
          await translateTextForPage("test text")
        } catch (error) {
          caught = error
        }

        expect(isTranslationCancelledError(caught)).toBe(true)
        expect(mockSendMessage).not.toHaveBeenCalled()
      })

      it("aborts when a new session replaces the captured one mid-request", async () => {
        mockSendMessage.mockResolvedValue("translated text")
        beginPageTranslationSession()
        mockGetConfigFromStorage.mockImplementation(async () => {
          // restart(): old session ends, a new one begins.
          endPageTranslationSession()
          beginPageTranslationSession()
          return DEFAULT_CONFIG
        })

        let caught: unknown
        try {
          await translateTextForPage("test text")
        } catch (error) {
          caught = error
        }

        expect(isTranslationCancelledError(caught)).toBe(true)
        expect(mockSendMessage).not.toHaveBeenCalled()
      })

      it("does not gate input translation (no session id)", async () => {
        mockSendMessage.mockResolvedValue("translated text")
        beginPageTranslationSession()
        endPageTranslationSession()

        const result = await translateTextForInput("hello", "en", "zh-Hans")

        expect(result).toBe("translated text")
        expect(mockSendMessage).toHaveBeenCalled()
      })
    })

    it("sends no request when the configured provider is disabled, even if another is enabled", async () => {
      const configuredId = DEFAULT_CONFIG.pageTranslation.providerId
      mockGetConfigFromStorage.mockResolvedValue({
        ...DEFAULT_CONFIG,
        providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) =>
          provider.id === configuredId
            ? { ...provider, enabled: false }
            : { ...provider, enabled: true, apiKey: "test-key" },
        ),
      })

      await expect(translateTextForPage("test text")).rejects.toThrow(new RegExp(configuredId))

      // The gate runs before the page context and before the queue: nothing
      // goes out, and no other provider is borrowed.
      expect(mockSendMessage).not.toHaveBeenCalled()
      expect(mockGetOrCreateWebPageContext).not.toHaveBeenCalled()
    })
  })

  describe("translateTextForPageTitle", () => {
    it("should use the latest original title instead of document.title when building webpage context", async () => {
      const llmConfig = {
        ...DEFAULT_CONFIG,
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          providerId: "openai-compatible-default",
          enableAIContentAware: false,
        },
      }

      mockGetConfigFromStorage.mockResolvedValue(llmConfig)
      mockSendMessage.mockImplementation(async (type: string) => {
        if (type === "enqueueTranslateRequest") {
          return "translated page title"
        }
        return undefined
      })
      document.title = "Translated Browser Title"

      const result = await translateTextForPageTitle("Source Title To Translate")

      expect(result).toBe("translated page title")
      expect(mockSendMessage).toHaveBeenCalledWith(
        "enqueueTranslateRequest",
        expect.objectContaining({
          text: "Source Title To Translate",
          webTitle: "Source Title To Translate",
          webContent: undefined,
        }),
      )
      expect(mockGetOrCreateWebPageContext).not.toHaveBeenCalled()
      expect(mockGetOrGenerateWebPageSummary).not.toHaveBeenCalled()
    })

    it("should include webpage content for AI-aware title translation", async () => {
      const llmConfig = {
        ...DEFAULT_CONFIG,
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          providerId: "openai-compatible-default",
          enableAIContentAware: true,
        },
      }

      mockGetConfigFromStorage.mockResolvedValue(llmConfig)
      mockSendMessage.mockImplementation(async (type: string) => {
        if (type === "enqueueTranslateRequest") {
          return "translated page title"
        }
        return undefined
      })

      const result = await translateTextForPageTitle("Source Title To Translate")

      expect(result).toBe("translated page title")
      expect(mockGetOrCreateWebPageContext).toHaveBeenCalledTimes(1)
      expect(mockGetOrGenerateWebPageSummary).not.toHaveBeenCalled()
      expect(mockSendMessage).toHaveBeenCalledWith(
        "enqueueTranslateRequest",
        expect.objectContaining({
          text: "Source Title To Translate",
          webTitle: "Source Title To Translate",
          webContent: "Body content",
          webSummary: undefined,
        }),
      )
    })

    it("should forward document.title to regular page translations", async () => {
      const llmConfig = {
        ...DEFAULT_CONFIG,
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          providerId: "openai-compatible-default",
          enableAIContentAware: false,
        },
      }

      mockGetConfigFromStorage.mockResolvedValue(llmConfig)
      mockSendMessage.mockImplementation(async (type: string) => {
        if (type === "enqueueTranslateRequest") {
          return "translated body text"
        }
        return undefined
      })
      document.title = "Translated Browser Title"

      const result = await translateTextForPage("Body text")

      expect(result).toBe("translated body text")
      expect(mockSendMessage).toHaveBeenCalledWith(
        "enqueueTranslateRequest",
        expect.objectContaining({
          text: "Body text",
          webTitle: "Translated Browser Title",
        }),
      )
    })
  })

  describe("translateTextForInput", () => {
    it("sends the page context with the input request", async () => {
      mockSendMessage.mockResolvedValue("translated input")

      const result = await translateTextForInput("hello", "en", "zh-Hans")

      expect(result).toBe("translated input")
      // Every provider in this build can be prompted, so the page's own words
      // ride along as context; the summary needs AI content awareness, which
      // is off here.
      expect(mockGetOrCreateWebPageContext).toHaveBeenCalledOnce()
      expect(mockGetOrGenerateWebPageSummary).not.toHaveBeenCalled()
      expect(mockSendMessage).toHaveBeenCalledWith(
        "enqueueTranslateRequest",
        expect.objectContaining({
          text: "hello",
          webTitle: "Document Title",
          webContent: "Body content",
        }),
      )
    })

    it("includes webpage summary for AI-aware llm input translations", async () => {
      const llmConfig = {
        ...DEFAULT_CONFIG,
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          enableAIContentAware: true,
        },
        inputTranslation: {
          ...DEFAULT_CONFIG.inputTranslation,
          providerId: "openai-compatible-default",
        },
      }

      mockGetConfigFromStorage.mockResolvedValue(llmConfig)
      mockSendMessage.mockImplementation(async (type: string) => {
        if (type === "enqueueTranslateRequest") {
          return "translated input"
        }
        if (type === "getOrGenerateWebPageSummary") {
          return "Generated summary"
        }
        return undefined
      })

      const result = await translateTextForInput("hello", "en", "zh-Hans")

      expect(result).toBe("translated input")
      expect(mockGetOrGenerateWebPageSummary).toHaveBeenCalledTimes(1)
      expect(mockSendMessage).toHaveBeenCalledWith(
        "enqueueTranslateRequest",
        expect.objectContaining({
          text: "hello",
          webTitle: "Document Title",
          webContent: "Body content",
          webSummary: "Generated summary",
        }),
      )
    })

    it("degrades to no summary when the optional summary fails", async () => {
      mockGetConfigFromStorage.mockResolvedValue({
        ...DEFAULT_CONFIG,
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          enableAIContentAware: true,
        },
      })
      mockGetOrGenerateWebPageSummary.mockRejectedValue(new Error("Weekly credit used up"))
      mockSendMessage.mockResolvedValue("translated input")

      // The summary is an optional extra: failing it must not kill the
      // translation the reader actually asked for.
      const result = await translateTextForInput("hello", "en", "zh-Hans")

      expect(result).toBe("translated input")
      expect(mockSendMessage).toHaveBeenCalledWith(
        "enqueueTranslateRequest",
        expect.objectContaining({ webSummary: undefined }),
      )
    })

    it("carries the language level the settings page wrote", async () => {
      mockGetConfigFromStorage.mockResolvedValue({
        ...DEFAULT_CONFIG,
        language: { ...DEFAULT_CONFIG.language, level: "advanced" },
      })
      mockSendMessage.mockResolvedValue("translated input")

      await translateTextForInput("hello", "en", "zh-Hans")

      expect(mockSendMessage).toHaveBeenCalledWith(
        "enqueueTranslateRequest",
        expect.objectContaining({
          langConfig: expect.objectContaining({ level: "advanced" }),
        }),
      )
    })

    it("refuses a disabled provider before sending anything", async () => {
      const configuredId = DEFAULT_CONFIG.inputTranslation.providerId
      mockGetConfigFromStorage.mockResolvedValue({
        ...DEFAULT_CONFIG,
        providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) =>
          provider.id === configuredId
            ? { ...provider, enabled: false }
            : { ...provider, enabled: true, apiKey: "sk-test" },
        ),
      })

      await expect(translateTextForInput("hello", "en", "zh-Hans")).rejects.toThrow(
        new RegExp(configuredId),
      )

      expect(mockSendMessage).not.toHaveBeenCalled()
    })
  })
})
