import type { BatchQueueConfig } from "@/types/config/translate"
import type { SubtitlesFragment } from "@/utils/subtitles/types"

/**
 * Leading cues that fit the limits; always at least one, so an oversized cue
 * still goes. The cut itself is deliberately unchanged (ADR-004): what M1
 * changed is what happens to a group once it is cut — one request for the whole
 * group instead of one per cue.
 *
 * Deliberately dependency-free: no imports, no browser API, no `import.meta`.
 * The evaluation harness loads this module on its own in a plain Node process
 * to check how a video is cut into groups, so it must run outside the
 * extension. The two imports above are type-only and are erased at runtime.
 */
export function takeBatch(
  pending: SubtitlesFragment[],
  limits: BatchQueueConfig,
): SubtitlesFragment[] {
  const batch: SubtitlesFragment[] = []
  let characters = 0
  for (const fragment of pending) {
    if (batch.length >= limits.maxItemsPerBatch) break
    if (batch.length > 0 && characters + fragment.text.length > limits.maxCharactersPerBatch) break
    batch.push(fragment)
    characters += fragment.text.length
  }
  return batch
}
