import type { Config } from "@/types/config/config"
import type { MatchedTerm } from "@/utils/glossary/types"
import type { SerializableProviderRef } from "@/utils/providers/provider-ref"

/**
 * One translated cue, identified by the id the model was given. The ids are
 * what make a group answer verifiable: the caller compares the set it sent with
 * the set that came back, and asks again for the ones missing.
 */
export interface SubtitleGroupItem {
  id: number
  text: string
}

/**
 * One group, as the content script sends it. `previousContext` is the previous
 * group's tail, read-only in the prompt; `cues` is what this request must
 * answer.
 */
export interface SubtitleGroupRequestData {
  /** Correlates the request with the incremental items the background pushes back. */
  requestId: string
  cues: SubtitleGroupItem[]
  previousContext: SubtitleGroupItem[]
  langConfig: Config["language"]
  providerRef: SerializableProviderRef
  scheduleAt: number
  webTitle?: string | null
  webDescription?: string | null
  summary?: string | null
  /** See `enqueueTranslateRequest` in `utils/message.ts`. */
  glossaryTerms?: MatchedTerm[]
  glossaryRevision?: number
}

/** Incremental items for one group, pushed from the background as they complete. */
export interface SubtitleGroupItemsData {
  requestId: string
  items: SubtitleGroupItem[]
}
