import type { LLMProviderConfig } from "@/types/config/provider"
import type { SubtitleGroupItem } from "@/types/subtitles-group"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { aiTranslateSubtitleGroup } from "../ai-group"

const mocks = vi.hoisted(() => ({
  streamText: vi.fn<(...args: any[]) => any>(),
  getLanguageModelForConfig: vi.fn<(...args: any[]) => any>(),
  buildLocalGenerateTextParams: vi.fn<(...args: any[]) => any>(),
}))

// The real `parsePartialJson` stays in place on purpose: the increment this
// test guards is exactly the reading of a half-written answer, and mocking the
// parser would let a broken caller keep passing against a broken stand-in.
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>()
  return { ...actual, streamText: mocks.streamText }
})

vi.mock("@/utils/providers/model", () => ({
  getLanguageModelForConfig: mocks.getLanguageModelForConfig,
}))

vi.mock("@/utils/providers/generate-params", () => ({
  buildLocalGenerateTextParams: mocks.buildLocalGenerateTextParams,
}))

const providerConfig: LLMProviderConfig = {
  id: "openai-compatible-default",
  name: "OpenAI compatible",
  provider: "openai-compatible",
  enabled: true,
  apiKey: "sk-test",
  baseURL: "https://api.example.com/v1",
  model: { model: "use-custom-model", isCustomModel: true, customModel: "gpt-5-mini" },
}

const prompts = { systemPrompt: "system", prompt: "prompt" }

describe("aiTranslateSubtitleGroup", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getLanguageModelForConfig.mockReturnValue("model")
    mocks.buildLocalGenerateTextParams.mockReturnValue({
      temperature: 0,
      providerOptions: undefined,
    })
  })

  it("hands each settled line to onItems while the group is still being written", async () => {
    let letTheStreamFinish!: () => void
    const streamMayFinish = new Promise<void>((resolve) => {
      letTheStreamFinish = resolve
    })
    let streamFinished = false

    async function* textStream() {
      yield '{"translations":['
      yield '{"id":1,"text":"第一句"},'
      yield '{"id":2,"text":"第二句"},'
      await streamMayFinish
      streamFinished = true
      yield '{"id":3,"text":"第三句"}]}'
    }

    mocks.streamText.mockReturnValue({ textStream: textStream() })

    const streamed: SubtitleGroupItem[][] = []
    const answer = aiTranslateSubtitleGroup(providerConfig, prompts, new Set([1, 2, 3]), {
      onItems: (items) => streamed.push([...items]),
    })

    // Item 1 is complete once item 2 has started, and it reaches the caller
    // then — while the model is still writing the rest of the group.
    await vi.waitFor(() => expect(streamed).toEqual([[{ id: 1, text: "第一句" }]]))
    expect(streamFinished).toBe(false)

    letTheStreamFinish()

    await expect(answer).resolves.toEqual([
      { id: 1, text: "第一句" },
      { id: 2, text: "第二句" },
      { id: 3, text: "第三句" },
    ])
    // Every line reached the caller once, in the order it was asked for.
    expect(streamed.flat()).toEqual([
      { id: 1, text: "第一句" },
      { id: 2, text: "第二句" },
      { id: 3, text: "第三句" },
    ])
  })

  it("answers an id the model skipped without waiting for a second parse of it", async () => {
    async function* textStream() {
      yield '{"translations":['
      yield '{"id":1,"text":"第一句"},'
      yield '{"id":3,"text":"第三句"}]}'
    }

    mocks.streamText.mockReturnValue({ textStream: textStream() })

    const streamed: SubtitleGroupItem[] = []
    const answer = await aiTranslateSubtitleGroup(providerConfig, prompts, new Set([1, 2, 3]), {
      onItems: (items) => streamed.push(...items),
    })

    // The caller compares what came back with what it asked for; an id the
    // model invented or skipped is not this layer's to fill in.
    expect(answer).toEqual([
      { id: 1, text: "第一句" },
      { id: 3, text: "第三句" },
    ])
    expect(streamed).toEqual(answer)
  })
})
