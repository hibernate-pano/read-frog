import type { SubtitlesFragment } from "../../types"
import type { PromptableProviderRef } from "@/utils/providers/provider-ref"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  sendMessage: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/message", () => ({ sendMessage: mocks.sendMessage }))

const LOCAL_REF: PromptableProviderRef = {
  kind: "local",
  config: {
    id: "openai-compatible-default",
    name: "OpenAI compatible",
    enabled: true,
    provider: "openai-compatible",
    baseURL: "https://api.example.com/v1",
    model: { model: "use-custom-model", isCustomModel: true, customModel: "my-model" },
  },
}

/** `chars` characters of text per fragment, one second apart. */
function makeFragments(count: number, chars: number): SubtitlesFragment[] {
  return Array.from({ length: count }, (_, i) => ({
    text: "x".repeat(chars),
    start: i * 1000,
    end: i * 1000 + 999,
  }))
}

/** Echo each input cue back as simplified VTT so the result length is countable. */
function vttEchoingInput(jsonContent: string): string {
  const cues = JSON.parse(jsonContent) as Array<{ s: number; e: number; t: string }>
  return `WEBVTT\n\n${cues.map((c) => `${c.s} --> ${c.e}\n${c.t}`).join("\n\n")}`
}

describe("aiSegmentBlock", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.sendMessage.mockImplementation(async (_name: string, data: { jsonContent: string }) =>
      vttEchoingInput(data.jsonContent),
    )
  })

  it("sends one request for the whole block and returns the recut cues", async () => {
    const { aiSegmentBlock } = await import("../ai-segmentation")

    const fragments = makeFragments(40, 2000)
    const result = await aiSegmentBlock(fragments, LOCAL_REF)

    // One provider call per block: the block is the unit the pipeline asks for.
    expect(mocks.sendMessage).toHaveBeenCalledTimes(1)
    expect(mocks.sendMessage).toHaveBeenCalledWith(
      "aiSegmentSubtitles",
      expect.objectContaining({ providerRef: LOCAL_REF }),
    )
    // Recutting must not drop cues — the transcript is the whole video's text.
    expect(result).toHaveLength(fragments.length)
  })

  it("sends nothing for an empty block", async () => {
    const { aiSegmentBlock } = await import("../ai-segmentation")

    await expect(aiSegmentBlock([], LOCAL_REF)).resolves.toEqual([])
    expect(mocks.sendMessage).not.toHaveBeenCalled()
  })

  it("throws rather than returning nothing when the model answers no cues", async () => {
    mocks.sendMessage.mockResolvedValue("")
    const { aiSegmentBlock } = await import("../ai-segmentation")

    await expect(aiSegmentBlock(makeFragments(2, 10), LOCAL_REF)).rejects.toThrow(
      /returned empty result/,
    )
  })
})
