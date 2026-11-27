import type { LLMProviderConfig } from "@/types/config/provider"
import type { SubtitleGroupItem } from "@/types/subtitles-group"
import { parsePartialJson, streamText } from "ai"
import { extractAISDKErrorMessage } from "@/utils/error/extract-message"
import { buildLocalGenerateTextParams } from "@/utils/providers/generate-params"
import { getLanguageModelForConfig } from "@/utils/providers/model"
import { attachRequestErrorMeta, getRequestErrorMeta } from "@/utils/request/retry-policy"
import {
  extractSubtitleGroupEntries,
  reconcileSubtitleGroupItems,
} from "@/utils/subtitles/processor/group-reconcile"

/**
 * A model that answers in a code fence despite being told not to is common
 * enough that stripping one is cheaper than failing the group.
 */
const CODE_FENCE_PATTERN = /^\s*```(?:json)?\s*|\s*```\s*$/g

function stripCodeFences(raw: string): string {
  return raw.replace(CODE_FENCE_PATTERN, "")
}

/**
 * The answers in one parse that are new, read out of a possibly-partial value.
 *
 * The decision itself lives in `processor/group-reconcile.ts`, where it has no
 * dependency on the SDK or the browser and can be checked on its own; this is
 * only the call that hands it the parse, the ids that went out, and what has
 * already been handed to the caller.
 */
function readSettledItems(
  value: unknown,
  requestedIds: ReadonlySet<number>,
  settled: ReadonlyMap<number, SubtitleGroupItem>,
): SubtitleGroupItem[] {
  return reconcileSubtitleGroupItems<SubtitleGroupItem>(
    extractSubtitleGroupEntries(value),
    requestedIds,
    [...settled.values()],
  ).fresh
}

async function parseLeniently(raw: string): Promise<unknown> {
  const cleaned = stripCodeFences(raw)
  try {
    return JSON.parse(cleaned)
  } catch {
    // Mid-stream the array is cut off; that is the normal case, not a failure.
    try {
      // `parsePartialJson` answers `{ value, state }`, not the value: passing
      // the wrapper on would leave every mid-stream parse looking like an
      // empty answer, and each line would wait for the whole group to finish.
      return (await parsePartialJson(cleaned)).value
    } catch {
      return undefined
    }
  }
}

export interface TranslateSubtitleGroupOptions {
  /** Called with items as they complete, so the first line can render before the last arrives. */
  onItems?: (items: SubtitleGroupItem[]) => void
  signal?: AbortSignal
}

/**
 * Translate one group of cues in a single streaming request (design §4.3).
 *
 * The prompt asks for a JSON array keyed by the cue ids. It is NOT a native
 * `json_schema` request on purpose: `getLanguageModelForConfig` sets
 * `supportsStructuredOutputs: true` for openai-compatible, which makes the SDK
 * send a strict schema that DeepSeek/Kimi/Qwen-compatible endpoints reject with
 * a 400. Constrained prompt + lenient parsing + an id check on the caller's
 * side runs on every compatible endpoint; the cost is the occasional retry for
 * an id the model skipped.
 *
 * Items are handed to `onItems` as soon as they are complete: while the array
 * is still open its last element may be cut in half, so everything before the
 * last one is final, and the last one is emitted at the end.
 */
export async function aiTranslateSubtitleGroup(
  providerConfig: LLMProviderConfig,
  prompts: { systemPrompt: string; prompt: string },
  requestedIds: ReadonlySet<number>,
  options: TranslateSubtitleGroupOptions = {},
): Promise<SubtitleGroupItem[]> {
  const { onItems, signal } = options
  const model = getLanguageModelForConfig(providerConfig)
  const { temperature, providerOptions } = buildLocalGenerateTextParams(providerConfig)

  const emitted = new Map<number, SubtitleGroupItem>()
  const emit = (items: readonly SubtitleGroupItem[]) => {
    const fresh = items.filter((item) => !emitted.has(item.id))
    if (fresh.length === 0) return
    for (const item of fresh) emitted.set(item.id, item)
    onItems?.(fresh)
  }

  try {
    const result = streamText({
      model,
      instructions: prompts.systemPrompt,
      prompt: prompts.prompt,
      temperature,
      providerOptions,
      abortSignal: signal,
      maxRetries: 0,
    })

    let raw = ""
    for await (const chunk of result.textStream) {
      raw += chunk
      const items = readSettledItems(await parseLeniently(raw), requestedIds, emitted)
      // The last element may be half-written; everything before it is settled.
      if (items.length > 1) emit(items.slice(0, -1))
    }

    emit(readSettledItems(await parseLeniently(raw), requestedIds, emitted))
  } catch (error) {
    const message = extractAISDKErrorMessage(error)
    const meta = getRequestErrorMeta(error)
    if (error instanceof Error) {
      error.message = message
      throw attachRequestErrorMeta(error, meta)
    }
    throw attachRequestErrorMeta(new Error(message), meta)
  }

  // In the order the caller asked for them, so a later consumer needs no sort.
  return [...requestedIds].flatMap((id) => {
    const item = emitted.get(id)
    return item ? [item] : []
  })
}
