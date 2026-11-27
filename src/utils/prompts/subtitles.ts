import type { TranslatePromptResult } from "./translate"
import type { SubtitlePromptContext } from "@/types/content"
import type { MatchedTerm } from "@/utils/glossary/types"
import { appendGlossaryToSystemPrompt } from "@/utils/glossary/prompt"
import { resolvePromptReplacementValue } from "./replacement-value"

/**
 * Bumped whenever the wording below changes in a way that changes the answer.
 *
 * It is part of the group cache key (`buildSubtitleGroupCacheKey`), so an edit
 * here invalidates the answers the old wording produced instead of leaving the
 * reader with lines translated under instructions that no longer apply.
 */
export const SUBTITLE_GROUP_PROMPT_VERSION = "v1"

/** One cue as the model sees it: the id it must echo back, and the line. */
export interface SubtitleGroupPromptCue {
  id: number
  text: string
}

export interface SubtitleGroupPromptInput {
  /** The target language, in English, as the rest of the prompt builders name it. */
  targetLangName: string
  /** The cues to translate, in order, ids included. */
  cues: readonly SubtitleGroupPromptCue[]
  /**
   * The previous group's trailing cues. Reference only: they tell the model
   * what a pronoun or an elided subject in this group refers to, and it must
   * neither translate them nor repeat them in its answer.
   */
  previousContext: readonly SubtitleGroupPromptCue[]
  context?: SubtitlePromptContext
  /**
   * The terms the caller matched against this group's text. Resolved where the
   * page URL is known, never here — a glossary is scoped to a site, and the
   * background serves every tab.
   */
  glossaryTerms?: readonly MatchedTerm[]
}

export const SUBTITLE_GROUP_PROMPT_MARKER =
  "## Current Subtitles (translate these, keep the [n] ids)"

/** "1" / "1 and 2" / "1, 2 and 3": the ids the model must not echo back. */
function formatIdList(ids: readonly number[]): string {
  if (ids.length <= 1) return ids.join("")
  return `${ids.slice(0, -1).join(", ")} and ${ids.at(-1)}`
}

function formatCueLines(cues: readonly SubtitleGroupPromptCue[]): string {
  return cues.map((cue) => `[${cue.id}] ${cue.text}`).join("\n")
}

/**
 * The instructions for one group of cues (design §4.3).
 *
 * Shape: the video's own context, the previous group's tail as read-only
 * reference, this group's numbered lines, and the exact JSON the answer must
 * take. The numbering is what makes a dropped or merged line visible — the
 * caller compares the ids that came back against the ids it sent, and asks
 * again for the ones missing.
 *
 * The prompt is a pure function of its input: no config read, no glossary
 * lookup, no clock. Callers fold it into the group's cache key, so two calls
 * with the same input must produce the same bytes.
 */
export function getSubtitleGroupPrompt(input: SubtitleGroupPromptInput): TranslatePromptResult {
  const { targetLangName, cues, previousContext, context, glossaryTerms } = input

  const title = resolvePromptReplacementValue(context?.webTitle, "No title available")
  const description = resolvePromptReplacementValue(
    context?.webDescription,
    "No description available",
  )
  const summary = resolvePromptReplacementValue(context?.videoSummary, "No summary available")

  const outputExample = JSON.stringify(cues.map((cue) => ({ id: cue.id, text: "..." }))).replaceAll(
    '"..."',
    '"…"',
  )

  const systemPrompt = [
    `You translate video subtitles into ${targetLangName}.`,
    "",
    `The lines are a spoken transcript. Translate what the speaker means the way a native ${targetLangName} subtitle writer would put it on screen: natural word order, contractions where the speaker uses them, and the register of speech — not a word-for-word rendering. Keep each line short enough to read while it is on screen.`,
    "",
    "Rules:",
    '1. Translate every numbered line under "Current Subtitles", and only those.',
    "2. Keep each line's [n] id: one output object per input line, same id, input order.",
    "3. A line may be the first or second half of a sentence continued by its neighbour. Translate such a pair so it reads as one sentence in the target language, while still answering line by line.",
    "4. Never merge two lines into one object, never split one line into two, never invent a line.",
    '5. The lines under "Previous Context" are reference only. Do not translate them and do not output them.',
    "6. Keep names, numbers, units and code as they are.",
    "7. Answer with the JSON array alone — no commentary, no notes, no code fence beyond the array itself.",
    "",
    "Output a JSON array, one object per id, in order:",
    outputExample,
    ...(previousContext.length > 0
      ? [`Do NOT output ids ${formatIdList(previousContext.map((cue) => cue.id))}.`]
      : []),
  ].join("\n")

  const promptSections = [
    "## Video Context",
    `Title: ${title}`,
    `Description: ${description}`,
    `Summary: ${summary}`,
  ]

  if (previousContext.length > 0) {
    promptSections.push(
      "",
      "## Previous Context (reference only, DO NOT translate, DO NOT output)",
      formatCueLines(previousContext),
    )
  }

  promptSections.push("", SUBTITLE_GROUP_PROMPT_MARKER, formatCueLines(cues))

  return {
    systemPrompt: appendGlossaryToSystemPrompt(systemPrompt, glossaryTerms ?? []),
    prompt: promptSections.join("\n"),
  }
}
