/**
 * The cache key of one subtitle group.
 *
 * The grouped path (design §4.3) sends a whole group of cues as one request,
 * next to the previous group's tail as read-only context. A cached answer is
 * only reusable when every input that shaped it is the same: the cues and their
 * ids, the context they were read against, the provider (its identity, which
 * includes the model — never its API key), the language pair, the exact
 * instructions sent, and which video the cues came from.
 *
 * Deliberately dependency-free: no imports, no browser API, no `import.meta`.
 * The evaluation harness loads this module on its own to check that two
 * differently-shaped groups never share a key, so it must run outside the
 * extension.
 */

export interface SubtitleGroupCacheCue {
  /** The id the model was told to echo back. */
  id: number
  text: string
}

export interface SubtitleGroupCacheKeyInput {
  /** The cues translated by this request, with their ids. */
  cues: readonly SubtitleGroupCacheCue[]
  /** The previous group's trailing cues, sent read-only. Empty when there is no previous group. */
  previousContext: readonly SubtitleGroupCacheCue[]
  /**
   * The provider as far as caching is concerned — in production the return of
   * `getProviderCacheIdentity(providerRef)`. It identifies the provider and the
   * model, never the key: any `apiKey`, `baseURL` credential or token field
   * found in it is dropped before hashing, so two readers sharing one endpoint
   * with different keys share their cache, and rotating a key does not throw
   * away a whole video's translations.
   */
  providerIdentity: unknown
  sourceCode: string
  targetCode: string
  /** The instructions exactly as sent, glossary section included. */
  systemPrompt: string
  /** The user prompt exactly as sent, with the numbered cues. */
  prompt: string
  /** Version of the prompt template that produced the two above (see `SUBTITLE_GROUP_PROMPT_VERSION`). */
  promptVersion: string
  /** How many cues one group holds under the config this ran with. */
  groupSize: number
  /** How many previous cues were sent as context (0 = none). */
  contextWindow: number
  /**
   * Which video the cues belong to: hash of the transcript, so the same line
   * said in two videos does not share an answer. `null` when the transcript
   * could not be identified (a live stream with no captions behind it).
   */
  transcriptIdentity: string | null
}

const KEY_PREFIX = "subtitles-group:v1:"

/** Fields whose value is a credential, matched by name at any depth. */
const SECRET_KEY_PATTERN = /(api[-_]?key|token|secret|password|authorization)/i

/**
 * A stable string for any JSON-ish value: object keys sorted, secrets dropped.
 * Two inputs that differ only in key order or in an API key produce the same
 * string.
 */
function canonicalize(value: unknown): string {
  if (value === null || value === undefined) return "null"
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null"
  if (typeof value === "boolean") return value ? "true" : "false"
  if (typeof value === "string") return JSON.stringify(value)
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalize(entry)).join(",")}]`
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record)
      .filter((key) => !SECRET_KEY_PATTERN.test(key))
      .sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(",")}}`
  }
  // Functions, symbols and the like: not something a provider identity holds.
  return "null"
}

function hashLane(text: string, seed: number): string {
  // FNV-1a, 32 bits. Two lanes with different offset bases give the key 64 bits
  // of spread, which is plenty for the handful of groups one video holds.
  let hash = seed
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, "0")
}

function hashCanonical(input: string): string {
  return `${hashLane(input, 0x811c9dc5)}${hashLane(input, 0x9e3779b9)}`
}

function encodeCues(cues: readonly SubtitleGroupCacheCue[]): string {
  return cues.map((cue) => `${cue.id}\u0000${cue.text}`).join("\u0001")
}

/**
 * The key one group's translation is cached under, or `null` when it must not
 * be cached at all.
 *
 * Equal keys mean one answer serves both requests; any difference in a field
 * that shaped the prompt gives a different key.
 *
 * A transcript that could not be identified gets no key rather than a key with
 * an empty video field (fail closed): two videos with the same lines would
 * otherwise hash the same, and one video's translation would be served for the
 * other. A miss costs one model call; a wrong hit puts another video's lines on
 * screen and keeps them there.
 */
export function buildSubtitleGroupCacheKey(input: SubtitleGroupCacheKeyInput): string | null {
  if (input.transcriptIdentity === null) {
    return null
  }

  const canonical = [
    encodeCues(input.cues),
    encodeCues(input.previousContext),
    canonicalize(input.providerIdentity),
    input.sourceCode,
    input.targetCode,
    input.systemPrompt,
    input.prompt,
    input.promptVersion,
    String(input.groupSize),
    String(input.contextWindow),
    input.transcriptIdentity,
  ].join("\u0002")

  return `${KEY_PREFIX}${hashCanonical(canonical)}`
}
