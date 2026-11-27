import type { SubtitleGroupPromptInput } from "@/utils/prompts/subtitles"
import { describe, expect, it } from "vitest"
import { getSubtitleGroupPrompt, SUBTITLE_GROUP_PROMPT_MARKER } from "@/utils/prompts/subtitles"

/**
 * The grouped subtitle prompt is the whole instruction the model answers from,
 * and it is also part of the request hash. These tests pin the parts a caller
 * depends on — the numbered current lines, the previous group's tail kept out
 * of the answer, the ids in the output example, and where the glossary block
 * lands — not the wording, which is free to change.
 */

const CURRENT_CUES = [
  { id: 1, text: "Hello" },
  { id: 2, text: "World" },
]

function build(overrides: Partial<SubtitleGroupPromptInput> = {}) {
  return getSubtitleGroupPrompt({
    targetLangName: "Chinese",
    cues: CURRENT_CUES,
    previousContext: [],
    context: {
      webTitle: "A video",
      webDescription: "A description",
      videoSummary: "A summary",
    },
    ...overrides,
  })
}

describe("getSubtitleGroupPrompt", () => {
  it("numbers the current group's lines under the marker, in order", () => {
    const { prompt, systemPrompt } = build()

    // The marker is the section the model is told to translate; each cue is
    // one numbered line under it, ids and order preserved.
    expect(prompt).toContain(`${SUBTITLE_GROUP_PROMPT_MARKER}\n[1] Hello\n[2] World`)
    // The target language is stated in the instructions.
    expect(systemPrompt.split("\n")[0]).toContain("Chinese")
  })

  it("shows one output object per current id, in order", () => {
    const { systemPrompt } = build()

    // The example is the answer shape the parser reads back: one object per
    // id, in the same order as the lines that went out.
    const exampleLine = systemPrompt.split("\n").find((line) => line.startsWith("[{"))
    expect(exampleLine).toBeDefined()
    const example = JSON.parse(exampleLine!) as Array<{ id: number; text: string }>
    expect(example.map((item) => item.id)).toEqual([1, 2])
    for (const item of example) expect(typeof item.text).toBe("string")
  })

  it("puts the previous group's tail in a reference-only section before the current lines", () => {
    const previousContext = [
      { id: 7, text: "Nice to meet you." },
      { id: 8, text: "How are you?" },
      { id: 9, text: "Good, thanks." },
    ]
    const { prompt, systemPrompt } = build({ previousContext })

    // The tail is shown, under its own heading, before the group it gives
    // context to.
    expect(prompt).toContain("## Previous Context")
    for (const cue of previousContext) expect(prompt).toContain(`[${cue.id}] ${cue.text}`)
    const markerIndex = prompt.indexOf(SUBTITLE_GROUP_PROMPT_MARKER)
    expect(prompt.indexOf("## Previous Context")).toBeLessThan(markerIndex)

    // It is reference only: none of it may appear among the lines to translate.
    const currentSection = prompt.slice(markerIndex)
    for (const cue of previousContext) expect(currentSection).not.toContain(`[${cue.id}]`)

    // The ids the model must not answer are named in the instructions.
    const forbidden = systemPrompt.split("\n").find((line) => line.startsWith("Do NOT output ids"))
    expect(forbidden).toBeDefined()
    for (const cue of previousContext) expect(forbidden).toContain(String(cue.id))
  })

  it("omits the reference section and the forbidden-id line when there is no previous context", () => {
    const { prompt, systemPrompt } = build({ previousContext: [] })

    expect(prompt).not.toContain("Previous Context")
    expect(systemPrompt).not.toContain("Do NOT output ids")
    // The current group is still fully described.
    expect(prompt).toContain(`${SUBTITLE_GROUP_PROMPT_MARKER}\n[1] Hello\n[2] World`)
  })

  it("appends matched glossary terms to the system prompt, after the answer instructions", () => {
    const { prompt, systemPrompt } = build({
      glossaryTerms: [
        { matchKey: "hello", source: "Hello", target: "你好", keepOriginal: false },
        { matchKey: "api", source: "API", target: "", keepOriginal: true },
      ],
    })

    expect(systemPrompt).toContain("Hello => 你好")
    expect(systemPrompt).toContain("API => KEEP ORIGINAL")
    // Terminology is instruction, not input: it must not leak into the user
    // prompt, where the model would read it as text to translate.
    expect(prompt).not.toContain("Terminology")
    expect(prompt).not.toContain("你好")
    // The block comes after the answer-shape instructions, so it cannot
    // displace the JSON contract.
    expect(systemPrompt.indexOf("## Terminology Rules")).toBeGreaterThan(
      systemPrompt.indexOf("Output a JSON array"),
    )
  })

  it("leaves both prompts byte-identical when no glossary terms matched", () => {
    // The finished prompt is part of the request hash: a user who owns a
    // glossary that matched nothing must look like a user with none.
    const withoutGlossary = build()
    const emptyGlossary = build({ glossaryTerms: [] })

    expect(emptyGlossary.systemPrompt).toBe(withoutGlossary.systemPrompt)
    expect(emptyGlossary.prompt).toBe(withoutGlossary.prompt)
  })

  it("fills missing or blank page context instead of leaving empty slots", () => {
    const { prompt } = build({ context: { webTitle: "", webDescription: "   " } })

    expect(prompt).toContain("Title: No title available")
    expect(prompt).toContain("Description: No description available")
    expect(prompt).toContain("Summary: No summary available")
  })

  it("is a pure function of its input: the same input produces the same bytes", () => {
    const input: SubtitleGroupPromptInput = {
      targetLangName: "Chinese",
      cues: CURRENT_CUES,
      previousContext: [{ id: 7, text: "Nice to meet you." }],
      context: {
        webTitle: "A video",
        webDescription: "A description",
        videoSummary: "A summary",
      },
    }

    expect(getSubtitleGroupPrompt(input)).toEqual(getSubtitleGroupPrompt(input))
  })
})
