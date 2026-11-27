import type { LLMProviderConfig } from "@/types/config/provider"
import { MockLanguageModelV3 } from "ai/test"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { aiTranslate } from "../ai"
import { aiTranslateSubtitleGroup } from "../ai-group"

/**
 * Regression tests for what the extension reads out of a model answer.
 *
 * The local gateway answers OpenAI-compatible responses that may carry a
 * `reasoning_content` beside the text and may echo a `model` it rewrote to its
 * own routing-group name. The AI SDK exposes the answer as `text` /
 * `textStream`; the extension must keep using only those and never validate
 * the echoed model. These tests run the real SDK against a mock model, so a
 * future switch to hand-parsing the raw response would fail here.
 */

const mocks = vi.hoisted(() => ({
  getLanguageModelForConfig: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/providers/model", () => ({
  getLanguageModelForConfig: mocks.getLanguageModelForConfig,
}))

const providerConfig: LLMProviderConfig = {
  id: "magpie-local-gateway",
  name: "MAGPIE 本地网关",
  enabled: true,
  provider: "openai-compatible",
  baseURL: "http://127.0.0.1:3425/v1",
  model: {
    model: "use-custom-model",
    isCustomModel: true,
    customModel: "auto/deepseek-v4.1-flash",
  },
}

const usage = {
  inputTokens: { total: 3, noCache: 3, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 4, text: 2, reasoning: 2 },
}

const promptResolver = vi.fn<(...args: any[]) => any>().mockResolvedValue({
  systemPrompt: "system",
  prompt: "prompt",
})

describe("answer reading against a gateway-shaped response", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    promptResolver.mockResolvedValue({ systemPrompt: "system", prompt: "prompt" })
  })

  it("returns the text and drops reasoning_content, whatever model the gateway echoes", async () => {
    const model = new MockLanguageModelV3({
      provider: "openai-compatible",
      modelId: "auto/deepseek-v4.1-flash",
      doGenerate: {
        content: [
          { type: "reasoning", text: "The reader wants a translation. This must not be shown." },
          { type: "text", text: "译文" },
        ],
        finishReason: { unified: "stop", raw: "stop" },
        usage,
        warnings: [],
        // The gateway rewrites the echoed model to `group/…`; it is not the
        // model that was asked for and must not be treated as an error.
        response: { modelId: "group/deepseek-v4.1-flash" },
      },
    })
    mocks.getLanguageModelForConfig.mockReturnValue(model)

    const answer = await aiTranslate("hello", "Chinese", providerConfig, promptResolver)

    expect(answer).toBe("译文")
    expect(answer).not.toContain("reader wants")
  })

  it("reads only textStream for a grouped subtitle answer, ignoring reasoning parts", async () => {
    const stream = new ReadableStream({
      start(controller) {
        const parts = [
          { type: "reasoning-start", id: "r1" },
          { type: "reasoning-delta", id: "r1", delta: "internal reasoning" },
          { type: "reasoning-end", id: "r1" },
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", delta: '{"translations":[{"id":1,' },
          { type: "text-delta", id: "t1", delta: '"text":"第一句"}]}' },
          { type: "text-end", id: "t1" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: "stop" },
            usage,
          },
        ]
        for (const part of parts) {
          controller.enqueue(part)
        }
        controller.close()
      },
    })
    const model = new MockLanguageModelV3({
      provider: "openai-compatible",
      modelId: "auto/deepseek-v4.1-flash",
      doStream: { stream } as any,
    })
    mocks.getLanguageModelForConfig.mockReturnValue(model)

    const answer = await aiTranslateSubtitleGroup(
      providerConfig,
      { systemPrompt: "system", prompt: "prompt" },
      new Set([1]),
    )

    expect(answer).toEqual([{ id: 1, text: "第一句" }])
  })
})
