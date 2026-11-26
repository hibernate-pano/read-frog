import type { SubtitleGroupCacheKeyInput } from "../cache-key"
import { describe, expect, it } from "vitest"
import { buildSubtitleGroupCacheKey } from "../cache-key"

/**
 * The five differences the grouped cache key must see. They all fail the same
 * way if it stops seeing one: two requests that shaped different prompts share
 * one answer, so the reader gets another group's lines — or pays for the same
 * group again after every reload.
 */
function makeInput(
  overrides: Partial<SubtitleGroupCacheKeyInput> = {},
): SubtitleGroupCacheKeyInput {
  return {
    cues: [
      { id: 3, text: "First line of the group." },
      { id: 4, text: "Second line of the group." },
    ],
    previousContext: [
      { id: 1, text: "The last thing we said before." },
      { id: 2, text: "And this line." },
    ],
    providerIdentity: {
      id: "openai-compatible-default",
      provider: "openai-compatible",
      model: "deepseek-chat",
      apiKey: "sk-first",
    },
    sourceCode: "en",
    targetCode: "zh-Hans",
    systemPrompt: "You translate subtitles.",
    prompt: "[3] First line of the group.\n[4] Second line of the group.",
    promptVersion: "v1",
    groupSize: 8,
    contextWindow: 2,
    transcriptIdentity: "transcript-a",
    ...overrides,
  }
}

describe("buildSubtitleGroupCacheKey", () => {
  it("gives a group of 6 cues a different key from the same cues at groupSize 8", () => {
    // The group size is part of the key because the prompt asks for that many
    // lines back: an answer produced for one shape is not trusted for another.
    expect(buildSubtitleGroupCacheKey(makeInput({ groupSize: 6 }))).not.toBe(
      buildSubtitleGroupCacheKey(makeInput({ groupSize: 8 })),
    )
  })

  it("gives no key at all when the transcript could not be identified", () => {
    // Fail closed. With an empty video field, two videos whose lines read the
    // same would hash the same — and one video's translation would be served
    // for the other, then stay on screen. A miss costs one model call.
    expect(buildSubtitleGroupCacheKey(makeInput({ transcriptIdentity: null }))).toBeNull()
  })

  it("gives the same cue a different key in a different group", () => {
    // "Okay." means what the lines around it mean, so the same text in another
    // group — other neighbours, other ids — must not reuse the answer.
    const inFirstGroup = makeInput({
      cues: [{ id: 3, text: "Okay." }],
      previousContext: [],
    })
    const inSecondGroup = makeInput({
      cues: [{ id: 9, text: "Okay." }],
      previousContext: [
        { id: 7, text: "Something else entirely." },
        { id: 8, text: "Another line." },
      ],
    })

    expect(buildSubtitleGroupCacheKey(inFirstGroup)).not.toBe(
      buildSubtitleGroupCacheKey(inSecondGroup),
    )
  })

  it("gives contextWindow 0 a different key from contextWindow 2", () => {
    // With no context the model reads the group cold; the answer it gives is
    // not the answer it gives with the previous two lines in front of it.
    expect(
      buildSubtitleGroupCacheKey(makeInput({ contextWindow: 0, previousContext: [] })),
    ).not.toBe(buildSubtitleGroupCacheKey(makeInput({ contextWindow: 2 })))
  })

  it("gives a changed prompt a different key", () => {
    // The prompt carries the glossary and the video context, so it has to be in
    // the key: a term added since the first run must reach the model.
    expect(
      buildSubtitleGroupCacheKey(makeInput({ prompt: "[3] First line.\n[4] Second." })),
    ).not.toBe(buildSubtitleGroupCacheKey(makeInput()))
    expect(buildSubtitleGroupCacheKey(makeInput({ promptVersion: "v2" }))).not.toBe(
      buildSubtitleGroupCacheKey(makeInput()),
    )
  })

  it("gives a changed API key the same key", () => {
    // Rotating a key, or two readers sharing one endpoint with their own keys,
    // must not throw away a video's translations: the key identifies the
    // provider and the model, never the credential.
    const first = makeInput({
      providerIdentity: {
        id: "openai-compatible-default",
        provider: "openai-compatible",
        model: "deepseek-chat",
        apiKey: "sk-first",
      },
    })
    const second = makeInput({
      providerIdentity: {
        id: "openai-compatible-default",
        provider: "openai-compatible",
        model: "deepseek-chat",
        apiKey: "sk-second",
      },
    })

    expect(buildSubtitleGroupCacheKey(second)).toBe(buildSubtitleGroupCacheKey(first))
    // …while a different model under the same id is a different key.
    expect(
      buildSubtitleGroupCacheKey(
        makeInput({
          providerIdentity: {
            id: "openai-compatible-default",
            provider: "openai-compatible",
            model: "gpt-4o-mini",
            apiKey: "sk-first",
          },
        }),
      ),
    ).not.toBe(buildSubtitleGroupCacheKey(first))
  })
})
