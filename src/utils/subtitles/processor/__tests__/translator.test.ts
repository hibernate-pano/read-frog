import type { Config } from "@/types/config/config"
import type { SerializableProviderRef } from "@/utils/providers/provider-ref"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { DEFAULT_PROVIDER_CONFIG } from "@/utils/constants/providers"
import {
  buildSubtitlesSummaryContextHash,
  fetchSubtitlesSummary,
  toFriendlyErrorMessage,
} from "../translator"

const { getLocalConfigMock, sendMessageMock } = vi.hoisted(() => ({
  getLocalConfigMock: vi.fn<(...args: any[]) => any>(),
  sendMessageMock: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/config/storage", () => ({
  getLocalConfig: getLocalConfigMock,
}))

vi.mock("@/utils/message", () => ({
  sendMessage: sendMessageMock,
}))

function configWith(overrides: Partial<Config> = {}): Config {
  return {
    ...DEFAULT_CONFIG,
    // A key, as a real install has before subtitles may call a remote provider.
    providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) => ({
      ...provider,
      apiKey: provider.apiKey ?? "sk-test",
    })),
    pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, enableAIContentAware: true },
    ...overrides,
  }
}

/** The default provider, as the content script would send it. */
function localProviderRef(
  id: string = DEFAULT_PROVIDER_CONFIG["openai-compatible"].id,
): SerializableProviderRef {
  return {
    kind: "local",
    config: { ...DEFAULT_PROVIDER_CONFIG["openai-compatible"], id, name: "OpenAI" },
  }
}

/** An API error as the content script gets it: messaging keeps its fields, not its class. */
function relayedApiError(statusCode: number, message: string, responseBody?: string) {
  return Object.assign(new Error(message), { name: "AI_APICallError", statusCode, responseBody })
}

beforeEach(() => {
  vi.clearAllMocks()
  getLocalConfigMock.mockResolvedValue(configWith())
  sendMessageMock.mockResolvedValue("translated subtitle")
})

describe("toFriendlyErrorMessage", () => {
  it("names the provider the request ran on", () => {
    const error = relayedApiError(404, "The model `gpt-9` does not exist.")

    expect(toFriendlyMessage(error)).toBe("OpenAI: The model `gpt-9` does not exist.")
  })

  it.each([
    [401, "subtitles.errors.aiAuthFailed"],
    [403, "subtitles.errors.aiAuthFailed"],
    [429, "subtitles.errors.aiRateLimited"],
    [500, "subtitles.errors.aiServiceUnavailable"],
    [502, "subtitles.errors.aiServiceUnavailable"],
    [503, "subtitles.errors.aiServiceUnavailable"],
  ])("says what a %i from the provider means, in our words", (statusCode, key) => {
    expect(toFriendlyMessage(relayedApiError(statusCode, "Incorrect API key provided"))).toBe(
      `OpenAI: ${key}`,
    )
  })

  it("keeps the provider's words when an empty balance answers 429 as well", () => {
    // No wait refills an account, so "too many requests" would send the reader
    // to do the one thing that cannot help.
    const quota = relayedApiError(
      429,
      "You exceeded your current quota, please check your plan and billing details.",
      JSON.stringify({ error: { type: "insufficient_quota", code: "insufficient_quota" } }),
    )

    expect(toFriendlyMessage(quota)).toBe(
      "OpenAI: You exceeded your current quota, please check your plan and billing details.",
    )
  })

  it("finds the status of an error the background wrapped", () => {
    const wrapped = new Error("Request failed", {
      cause: relayedApiError(401, "Incorrect API key provided"),
    })

    expect(toFriendlyMessage(wrapped)).toBe("OpenAI: subtitles.errors.aiAuthFailed")
  })

  it("translates an empty answer into our own words", () => {
    expect(toFriendlyMessage(new Error("No Response from model"))).toBe(
      "OpenAI: subtitles.errors.aiNoResponse",
    )
  })
})

function toFriendlyMessage(error: unknown): string {
  return toFriendlyErrorMessage(error, localProviderRef())
}

describe("fetchSubtitlesSummary", () => {
  it("asks the background for a summary with the resolved provider", async () => {
    sendMessageMock.mockResolvedValue("Generated summary")

    const result = await fetchSubtitlesSummary({
      videoTitle: "Video title",
      subtitlesTextContent: "subtitle transcript",
    })

    expect(result).toBe("Generated summary")
    expect(sendMessageMock).toHaveBeenCalledWith(
      "getSubtitlesSummary",
      expect.objectContaining({
        videoTitle: "Video title",
        subtitlesContext: "subtitle transcript",
        providerRef: expect.objectContaining({
          kind: "local",
          config: expect.objectContaining({
            id: DEFAULT_PROVIDER_CONFIG["openai-compatible"].id,
          }),
        }),
      }),
    )
  })

  it("returns null when the background has no summary", async () => {
    sendMessageMock.mockResolvedValueOnce(null)

    expect(
      await fetchSubtitlesSummary({
        videoTitle: "Video title",
        subtitlesTextContent: "subtitle transcript",
      }),
    ).toBeNull()
  })

  it("returns null without asking when AI content awareness is off", async () => {
    getLocalConfigMock.mockResolvedValueOnce(
      configWith({
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, enableAIContentAware: false },
      }),
    )

    expect(
      await fetchSubtitlesSummary({
        videoTitle: "Video title",
        subtitlesTextContent: "subtitle transcript",
      }),
    ).toBeNull()
    expect(sendMessageMock).not.toHaveBeenCalled()
  })

  it("takes an explicit config snapshot instead of reading current settings", async () => {
    await fetchSubtitlesSummary(
      { videoTitle: "Video title", subtitlesTextContent: "subtitle transcript" },
      configWith(),
    )

    expect(getLocalConfigMock).not.toHaveBeenCalled()
    expect(sendMessageMock).toHaveBeenCalledWith(
      "getSubtitlesSummary",
      expect.objectContaining({ videoTitle: "Video title" }),
    )
  })

  it("skips outright for a session that already narrowed to no provider", async () => {
    const result = await fetchSubtitlesSummary(
      { videoTitle: "Video title", subtitlesTextContent: "subtitle transcript" },
      undefined,
      null,
    )

    expect(result).toBeNull()
    expect(sendMessageMock).not.toHaveBeenCalled()
  })
})

describe("buildSubtitlesSummaryContextHash", () => {
  it("keys on the transcript, not on the page around it", () => {
    const first = buildSubtitlesSummaryContextHash(
      { subtitlesTextContent: "same transcript" },
      localProviderRef(),
    )
    const sameText = buildSubtitlesSummaryContextHash(
      { subtitlesTextContent: "same transcript" },
      localProviderRef(),
    )
    const differentText = buildSubtitlesSummaryContextHash(
      { subtitlesTextContent: "different transcript" },
      localProviderRef(),
    )

    expect(first).toBe(sameText)
    expect(first).not.toBe(differentText)
  })

  it("gives another provider another hash", () => {
    expect(
      buildSubtitlesSummaryContextHash(
        { subtitlesTextContent: "same transcript" },
        localProviderRef("other-provider"),
      ),
    ).not.toBe(
      buildSubtitlesSummaryContextHash(
        { subtitlesTextContent: "same transcript" },
        localProviderRef(),
      ),
    )
  })

  it("gives no hash when there is no transcript to identify", () => {
    expect(buildSubtitlesSummaryContextHash({ subtitlesTextContent: "   " })).toBeUndefined()
  })

  it("hashes the cleaned text, capped at the cleaning limit", () => {
    const prefix = "a".repeat(3000)
    const first = buildSubtitlesSummaryContextHash(
      { subtitlesTextContent: `${prefix}tail-a` },
      localProviderRef(),
    )
    const second = buildSubtitlesSummaryContextHash(
      { subtitlesTextContent: `${prefix}tail-b` },
      localProviderRef(),
    )
    const differentWithinLimit = buildSubtitlesSummaryContextHash(
      { subtitlesTextContent: `${"b".repeat(3000)}tail-a` },
      localProviderRef(),
    )

    // Past the cap the tail no longer reaches the hash.
    expect(first).toBe(second)
    expect(first).not.toBe(differentWithinLimit)
  })
})
