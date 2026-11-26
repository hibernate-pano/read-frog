/**
 * Deciding what a model's answer to a subtitle-group request actually said.
 *
 * This is split out from the streaming request in
 * `host/translate/api/ai-group.ts` on purpose: what needs checking is the
 * decision, not the transport. Given the entries a parse produced and the ids
 * that went out, this says which answers are new, which ids are still
 * unanswered, which entries answer nothing that was asked, and which are not
 * answers at all.
 *
 * Deliberately dependency-free: no imports, no browser API, no `import.meta`.
 * The evaluation harness loads this module on its own in a plain Node process
 * to check how a model's answer is read — a dropped line, an invented line, a
 * replaced line — so it must run outside the extension.
 */

/** The one shape both sides of a group request agree on: a cue id and its text. */
export interface SubtitleGroupItemLike {
  id: number
  text: string
}

export interface SubtitleGroupReconciliation<
  T extends SubtitleGroupItemLike = SubtitleGroupItemLike,
> {
  /** Answers for ids that were asked for and had not been answered before. */
  fresh: T[]
  /** Requested ids nothing in the entries answers. */
  missing: number[]
  /** Well-formed entries whose id nobody asked for: the model inventing a line. */
  extra: T[]
  /** Entries that are not a `{ id, text }` pair and so answer nothing. */
  invalid: unknown[]
}

/**
 * The list out of a possibly-partial parsed value.
 *
 * Tolerant about the container — a bare array, or an object holding the array
 * under a name — because a compatibility endpoint that only does `json_object`
 * may wrap the answer.
 */
export function extractSubtitleGroupEntries(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (value && typeof value === "object") {
    const found = Object.values(value as Record<string, unknown>).find(Array.isArray)
    if (found) return found
  }
  return []
}

function toItem(entry: unknown): SubtitleGroupItemLike | null {
  if (!entry || typeof entry !== "object") return null
  const { id, text } = entry as { id?: unknown; text?: unknown }
  // Endpoints differ on whether they quote the id; both mean the same cue.
  const numericId = typeof id === "string" ? Number(id) : id
  if (typeof numericId !== "number" || !Number.isFinite(numericId)) return null
  if (typeof text !== "string") return null
  return { id: numericId, text }
}

/**
 * Sort the items received so far in one group's answer into what is settled,
 * what is still missing, what was never asked for, and what could not be read.
 *
 * `receivedItems` is the answer read so far — the raw text is re-parsed as it
 * streams in, so this grows while the model writes. Calling it once per chunk
 * is the incremental contract: `fresh` only grows, `missing` only shrinks, and
 * no id appears in `fresh` twice, so a caller can emit `fresh` as it comes
 * without waiting for the group to finish (design §4.3) and without rendering
 * a line twice.
 *
 * `alreadyReceived` is what the caller has already taken from earlier calls.
 * Passing it back makes `fresh` the items settled *since then* — the answer to
 * "what is new", which is what a streaming caller actually renders. Leaving it
 * out gives every item settled so far, which is what a one-shot check wants.
 */
export function reconcileSubtitleGroupItems<
  T extends SubtitleGroupItemLike = SubtitleGroupItemLike,
>(
  receivedItems: readonly unknown[],
  requestedIds: ReadonlySet<number>,
  alreadyReceived: readonly SubtitleGroupItemLike[] = [],
): SubtitleGroupReconciliation<T> {
  const fresh: SubtitleGroupItemLike[] = []
  const extra: SubtitleGroupItemLike[] = []
  const invalid: unknown[] = []
  const answered = new Set<number>(
    alreadyReceived.map((item) => item.id).filter((id) => requestedIds.has(id)),
  )

  for (const entry of receivedItems) {
    const item = toItem(entry)
    if (!item) {
      invalid.push(entry)
      continue
    }
    // An id nobody asked for is the model inventing a line: dropping it keeps
    // another cue's translation from landing on this one.
    if (!requestedIds.has(item.id)) {
      extra.push(item)
      continue
    }
    // The same entry comes back in every re-parse of the growing text; the
    // first one settled it.
    if (answered.has(item.id)) continue
    answered.add(item.id)
    fresh.push(item)
  }

  return {
    fresh: fresh as T[],
    missing: [...requestedIds].filter((id) => !answered.has(id)),
    extra: extra as T[],
    invalid,
  }
}
