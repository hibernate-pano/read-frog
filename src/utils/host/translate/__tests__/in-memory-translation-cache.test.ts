import { beforeEach, describe, expect, it, vi } from "vitest"
import { NO_TRANSLATION_SENTINEL } from "@/utils/constants/prompt"
import { DEFAULT_PROVIDER_CONFIG } from "@/utils/constants/providers"
import { sendMessage } from "@/utils/message"
import { TranslationCancelledError } from "@/utils/request/cancellation"
import {
  clearInMemoryTranslationCache,
  getInMemoryTranslation,
  IN_MEMORY_TRANSLATION_CACHE_MAX_ENTRIES,
  storeInMemoryTranslation,
} from "../in-memory-translation-cache"
import { translateTextCore } from "../translate-text"
import { beginPageTranslationSession, endPageTranslationSession } from "../translation-session"

vi.mock("@/utils/message", () => ({
  sendMessage: vi.fn<(...args: any[]) => any>(),
}))

// The memory tier is provider-agnostic; a local provider ref is what every
// page request carries in this build.
const openAICompatibleProviderConfig = {
  kind: "local" as const,
  id: DEFAULT_PROVIDER_CONFIG["openai-compatible"].id,
  name: DEFAULT_PROVIDER_CONFIG["openai-compatible"].name,
  config: DEFAULT_PROVIDER_CONFIG["openai-compatible"],
} as never

const langConfig = {
  sourceCode: "en" as const,
  targetCode: "zh-Hans" as const,
  level: "intermediate" as const,
}

const sendMessageMock = vi.mocked(sendMessage)

function setup() {
  // Module-level state survives across tests in this file: drop any session
  // and cached entries a previous test left behind.
  endPageTranslationSession()
  clearInMemoryTranslationCache()

  const sessionId = beginPageTranslationSession()
  const translate = (text: string, overrides: Record<string, unknown> = {}) =>
    translateTextCore({
      text,
      langConfig,
      providerConfig: openAICompatibleProviderConfig,
      sessionId,
      ...overrides,
    })

  return { translate }
}

describe("in-memory translation tier in translateTextCore", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("serves a repeated page request from memory without a second background round trip", async () => {
    const { translate } = setup()
    sendMessageMock.mockResolvedValue("你好")

    await expect(translate("Hello")).resolves.toBe("你好")
    await expect(translate("Hello")).resolves.toBe("你好")

    // A virtualized page recreating its nodes re-runs this exact call; the
    // second run must not pay the message round trip again.
    expect(sendMessageMock).toHaveBeenCalledTimes(1)
  })

  it("misses when the request identity differs", async () => {
    const { translate } = setup()
    sendMessageMock.mockResolvedValueOnce("你好").mockResolvedValueOnce("こんにちは")

    await expect(translate("Hello")).resolves.toBe("你好")
    await expect(
      translate("Hello", { langConfig: { ...langConfig, targetCode: "ja" as const } }),
    ).resolves.toBe("こんにちは")

    expect(sendMessageMock).toHaveBeenCalledTimes(2)
  })

  it("does not cache outside a page-translation session", async () => {
    const { translate } = setup()
    sendMessageMock.mockResolvedValue("你好")

    await expect(translate("Hello", { sessionId: undefined })).resolves.toBe("你好")
    await expect(translate("Hello", { sessionId: undefined })).resolves.toBe("你好")

    expect(sendMessageMock).toHaveBeenCalledTimes(2)
  })

  it("forceRetranslation bypasses the read but refreshes the stored entry", async () => {
    const { translate } = setup()
    sendMessageMock.mockResolvedValueOnce("旧译文").mockResolvedValueOnce("新译文")

    await expect(translate("Hello")).resolves.toBe("旧译文")
    await expect(translate("Hello", { forceRetranslation: true })).resolves.toBe("新译文")
    // The forced result must replace the remembered one, or a later remount
    // would resurrect the translation the user explicitly replaced.
    await expect(translate("Hello")).resolves.toBe("新译文")

    expect(sendMessageMock).toHaveBeenCalledTimes(2)
  })

  it("remembers the no-translation sentinel as an empty result", async () => {
    const { translate } = setup()
    sendMessageMock.mockResolvedValue(NO_TRANSLATION_SENTINEL)

    await expect(translate("Hello")).resolves.toBe("")
    await expect(translate("Hello")).resolves.toBe("")

    expect(sendMessageMock).toHaveBeenCalledTimes(1)
  })

  it("does not memorize empty results", async () => {
    const { translate } = setup()
    sendMessageMock.mockResolvedValue("")

    await expect(translate("Hello")).resolves.toBe("")
    await expect(translate("Hello")).resolves.toBe("")

    // An empty result must stay retryable, mirroring the background's
    // truthy-only cache write.
    expect(sendMessageMock).toHaveBeenCalledTimes(2)
  })

  it("throws for a cancelled session instead of serving from memory", async () => {
    const { translate } = setup()
    sendMessageMock.mockResolvedValue("你好")

    await expect(translate("Hello")).resolves.toBe("你好")
    endPageTranslationSession()

    await expect(translate("Hello")).rejects.toBeInstanceOf(TranslationCancelledError)
    expect(sendMessageMock).toHaveBeenCalledTimes(1)
  })
})

describe("in-memory translation cache store", () => {
  it("evicts the least recently used entry past the cap", () => {
    clearInMemoryTranslationCache()

    for (let i = 0; i < IN_MEMORY_TRANSLATION_CACHE_MAX_ENTRIES; i++) {
      storeInMemoryTranslation(`hash-${i}`, `t-${i}`)
    }
    // Touch the oldest entry so recency, not insertion order, decides.
    expect(getInMemoryTranslation("hash-0")).toBe("t-0")

    storeInMemoryTranslation("hash-overflow", "t-overflow")

    expect(getInMemoryTranslation("hash-0")).toBe("t-0")
    expect(getInMemoryTranslation("hash-1")).toBeUndefined()
    expect(getInMemoryTranslation("hash-overflow")).toBe("t-overflow")
  })

  it("ignores empty translations", () => {
    clearInMemoryTranslationCache()

    storeInMemoryTranslation("hash-empty", "")
    expect(getInMemoryTranslation("hash-empty")).toBeUndefined()
  })
})
