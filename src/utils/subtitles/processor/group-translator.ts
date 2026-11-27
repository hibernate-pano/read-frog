import type { SubtitlesVideoContext } from "./translator"
import type { Config } from "@/types/config/config"
import type { SubtitleGroupItem } from "@/types/subtitles-group"
import type { SerializableProviderRef } from "@/utils/providers/provider-ref"
import { getRandomUUID } from "@/utils/crypto-polyfill"
import { resolveGlossaryTerms } from "@/utils/glossary/active-matcher"
import { normalizePromptContextValue } from "@/utils/host/translate/translate-text"
import { createLogger } from "@/utils/logging/logger"
import { onMessage, sendMessage } from "@/utils/message"
import { isEmptyTranslation } from "./group-reconcile"

const log = createLogger("subtitles/group-translator")

/** Item listeners by request id: what the background pushes back while a group streams. */
const listeners = new Map<string, (items: SubtitleGroupItem[]) => void>()
let subscribed = false

/**
 * The background streams a group's items to this tab as it parses them. One
 * listener for the whole tab, registered the first time a group runs: the
 * messaging layer allows a single listener per message type per context.
 */
function ensureSubscribed() {
  if (subscribed) return
  subscribed = true
  onMessage("subtitleGroupItems", ({ data }) => {
    listeners.get(data.requestId)?.(data.items)
  })
}

export interface TranslateSubtitleGroupInput {
  /** The cues to translate, in order, with the ids the model must echo back. */
  cues: readonly SubtitleGroupItem[]
  /** The previous group's tail: read-only, never answered. */
  previousContext: readonly SubtitleGroupItem[]
  videoContext: SubtitlesVideoContext
  config: Config
  providerRef: SerializableProviderRef
  /**
   * Called as each item completes, before the group finishes, so the line can
   * render while the rest of the group is still being written. Blank-source
   * cues are reported first, before any request goes out.
   */
  onItems?: (items: SubtitleGroupItem[]) => void
}

/**
 * Translate one group of cues (design §4.3): one request, one streaming answer
 * keyed by cue id.
 *
 * A cue whose source text is blank needs no translation. It is pre-filled as
 * answered with its own empty text, so it is never sent to the model and never
 * counts as missing. A group of nothing but blank cues makes no request at all.
 *
 * The ids that come back are checked against the ids that went out. Anything
 * missing is asked for once more, on its own — a model that skipped a line does
 * not cost the whole group another request — and anything still missing after
 * that is reported to the caller as absent rather than filled with a guess. A
 * cue the model answers with blank text counts as missing, so it takes part in
 * that same retry and, if it comes back blank again, fails the same way.
 *
 * The re-ask happens ONCE and carries only the ids still missing. That bound is
 * the point: a model answering the same cue with an empty line over and over
 * costs the user exactly two requests, never a loop. Do not turn this into a
 * retry loop — an unbounded one spends the user's quota on one stubborn cue.
 *
 * Returns what the model answered plus the cues that needed no translation
 * (blank source), in input order. A cue still unanswered after the one re-ask
 * is absent from the result, which is how the caller learns it failed.
 */
export async function translateSubtitleGroup(
  input: TranslateSubtitleGroupInput,
): Promise<SubtitleGroupItem[]> {
  ensureSubscribed()

  const { cues, videoContext, config, providerRef } = input
  const received = new Map<number, SubtitleGroupItem>()

  // A blank source line has nothing to translate. Pre-fill it as answered with
  // its own empty text: it is never sent to the model and never counts as
  // missing, so it cannot trigger a re-ask. Reporting it through `onItems` is
  // what settles it in the caller — a cue left out entirely would still look
  // untranslated and be asked for again on the next pass.
  const blankItems = cues
    .filter((cue) => isEmptyTranslation(cue.text))
    .map((cue) => ({ id: cue.id, text: "" }))
  for (const item of blankItems) received.set(item.id, item)
  if (blankItems.length > 0) input.onItems?.(blankItems)

  // Only the cues with text go to the model.
  const cuesToAsk = cues.filter((cue) => !isEmptyTranslation(cue.text))
  // A group of nothing but blank cues has nothing to ask: no request at all.
  if (cuesToAsk.length === 0) return cues.map((cue) => received.get(cue.id) ?? cue)

  const requested = new Map(cuesToAsk.map((cue) => [cue.id, cue]))

  const collect = (items: readonly SubtitleGroupItem[]) => {
    const fresh = items.filter(
      (item) =>
        requested.has(item.id) &&
        !received.has(item.id) &&
        // A blank answer is not an answer: leaving it out of `received` keeps
        // the cue in `missing`, so the one retry asks for it again, and keeps a
        // blank line off the screen. Without this an empty answer would look
        // like a finished one and the cue would stay untranslated forever.
        !isEmptyTranslation(item.text),
    )
    if (fresh.length === 0) return
    for (const item of fresh) received.set(item.id, item)
    input.onItems?.(fresh)
  }

  // Resolved once for the whole group, against the text the group is sent with:
  // the glossary is scoped to the page, which only this side knows, and a
  // per-id retry must not quietly drop the terms the first request carried.
  const groupText = cuesToAsk.map((cue) => cue.text).join("\n")
  const { terms: glossaryTerms, revision: glossaryRevision } = await resolveGlossaryTerms(
    groupText,
    config.glossary.enabled,
    config.language.targetCode,
  )

  const requestOnce = async (wanted: readonly SubtitleGroupItem[]) => {
    const requestId = getRandomUUID()
    listeners.set(requestId, collect)
    try {
      const items = await sendMessage("translateSubtitleGroup", {
        requestId,
        cues: [...wanted],
        previousContext: [...input.previousContext],
        langConfig: config.language,
        providerRef,
        scheduleAt: Date.now(),
        webTitle: normalizePromptContextValue(videoContext.videoTitle),
        webDescription: normalizePromptContextValue(videoContext.videoDescription),
        summary: config.pageTranslation.enableAIContentAware
          ? normalizePromptContextValue(videoContext.summary)
          : undefined,
        glossaryTerms,
        glossaryRevision,
      })
      collect(items)
    } finally {
      listeners.delete(requestId)
    }
  }

  await requestOnce(cuesToAsk)

  // One re-ask, and only for the ids still unanswered (blank answers included).
  // Straight-line on purpose: no loop, no recursion, so this is the whole retry
  // budget however the model behaves.
  const missing = cuesToAsk.filter((cue) => !received.has(cue.id))
  if (missing.length > 0) {
    log.debug("A group came back short; asking for the missing ids", {
      missing: missing.map((cue) => cue.id),
    })
    await requestOnce(missing)
  }

  return cues.flatMap((cue) => {
    const item = received.get(cue.id)
    return item ? [item] : []
  })
}
