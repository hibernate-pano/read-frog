/**
 * Page-level registry of the translations the translationOnly mode wrote into
 * the site's OWN text nodes and attributes, so a shutdown can put the
 * originals back even when the site's own swap record is gone (#171).
 *
 * Why a string registry instead of node references: the site can serialize the
 * region (the classic `innerHTML = innerHTML` snapshot re-render) and thereby
 * REPLACE the nodes we swapped. The swap record keyed on those nodes dies with
 * them, so the restore path never runs and the translation stays on the page
 * forever. The only thing that survives such a rewrite is the translation
 * string itself — and a registry keyed by that string can still find the copy
 * the site froze into the DOM and put the original back.
 *
 * Matching is exact, whole-string equality (`node.data === translated`). A
 * fuzzy or substring match could rewrite text the site owns (the same words
 * may legitimately appear in the site's own copy), so the registry refuses
 * anything less than an exact hit, and requires the number of exact hits on
 * the page to be EXACTLY the number of copies still outstanding: more means
 * the string is ambiguous, fewer means the site already changed it. Either way
 * the registry writes nothing.
 *
 * Known boundaries (implementation notes, not user documentation):
 *  1. The site can overwrite our restore again — it may have stored the
 *     translation as its own content. A reload is the only complete fix, which
 *     is why the residual toast says "reload the page".
 *  2. Exact matching means a site that merges the translation with its own
 *     text in one text node cannot be restored (counted as a residual).
 *  3. Translations shorter than RESIDUAL_MIN_TRANSLATED_LENGTH are never
 *     restored (a short string is far too easy to hit by accident), but they
 *     are still reported when they remain on the page, so a failure is never
 *     silent.
 *  4. Entries belong to the current route: a same-document URL change clears
 *     the whole registry, so nothing crosses a route boundary.
 *  5. The registry is consumed on the shutdown path only (never while the
 *     translation runs), so a site rewriting its own content mid-session keeps
 *     its content.
 */

import { CONTENT_WRAPPER_CLASS } from "../../../constants/dom-labels"
import { isHTMLElement } from "../../dom/filter"
import { deepQueryAllSelector } from "../../dom/find"
import {
  TRANSLATABLE_ATTRIBUTE_NAMES,
  TRANSLATABLE_INPUT_VALUE_TYPES,
} from "../dom/translation-html-attributes"
import { prepareTranslationText } from "../text-preparation"
import { markExtensionDrivenCharacterData } from "./translation-state"

/**
 * The cap is generous for a single page (the largest unit count observed in
 * the wild is ~400 paragraphs) while bounding a long session. Values are
 * translation strings only, so even the full cap stays around a megabyte.
 */
export const RESIDUAL_MAX_ENTRIES = 2000

/**
 * A translation shorter than this is never restored: a short string (a two
 * word button label) is far too likely to also occur in the site's own text,
 * and an exact-match restore on it could rewrite content we never touched.
 * It is still registered, so an unrestorable one is reported, not silent.
 */
export const RESIDUAL_MIN_TRANSLATED_LENGTH = 12

export interface ResidualEntry {
  kind: "text" | "attr"
  /** The attribute name for `kind: "attr"`; absent for text entries. */
  name?: string
  translated: string
  /**
   * The value we replaced. For an attribute entry, "" means the attribute was
   * absent (or empty) before we wrote it — the restore removes it.
   */
  original: string
  /** How many copies of this string we wrote that are still outstanding. */
  count: number
  /** Two different originals for one string: the string cannot be restored. */
  ambiguous: boolean
  /** False when a length floor makes this entry unusable for a restore. */
  restorable: boolean
  /**
   * `translated` after `prepareTranslationText`, computed once at
   * registration: the identity query compares prepared text, and normalizing
   * every entry on every paragraph would cost a regex run per entry.
   */
  prepared: string
}

/** Attribute key = name + NUL + value; the NUL cannot occur in either half. */
function attributeKey(name: string, value: string): string {
  return `${name}\u0000${value}`
}

/** Unicode code points, not UTF-16 units: an emoji counts as one. */
function countCodePoints(value: string): number {
  let count = 0
  for (const _ of value) count += 1
  return count
}

const entries = new Map<string, ResidualEntry>()
/** Entries the LRU cap dropped: reported, never restored. */
const evicted = new Map<string, ResidualEntry>()
/** runId → (entry key → copies this run registered). */
const copiesByRun = new Map<string, Map<string, number>>()
/**
 * Strings a route change left frozen on the page. They can never be restored —
 * their mapping was dropped with the route that wrote them — but they are still
 * OUR translation sitting in the site's DOM, so the next shutdown reports them
 * instead of pretending the page is clean.
 */
let routeResidue = 0
let toastShown = false

function trackRunCopy(runId: string, key: string, delta: number): void {
  const runCopies = copiesByRun.get(runId) ?? new Map<string, number>()
  const next = (runCopies.get(key) ?? 0) + delta
  if (next > 0) runCopies.set(key, next)
  else runCopies.delete(key)
  if (runCopies.size > 0) copiesByRun.set(runId, runCopies)
  else copiesByRun.delete(runId)
}

/**
 * Forget every run's claim on one key — used when the recorded copy count is
 * reconciled against the page, so a later `dropResidualsForRun` cannot take
 * the count below what is actually outstanding.
 */
function forgetCopiesForKey(key: string): void {
  for (const [runId, runCopies] of copiesByRun) {
    if (!runCopies.delete(key)) continue
    if (runCopies.size === 0) copiesByRun.delete(runId)
  }
}

/**
 * Drop the least recently registered entry. Its mapping is gone for good, so
 * it moves to the report-only map instead of being silently forgotten.
 */
function evictOldest(): void {
  const oldest = entries.keys().next().value
  if (oldest === undefined) return
  const entry = entries.get(oldest)!
  entries.delete(oldest)
  evicted.set(oldest, entry)
  while (evicted.size > RESIDUAL_MAX_ENTRIES) {
    const stale = evicted.keys().next().value
    if (stale === undefined) break
    evicted.delete(stale)
  }
}

/**
 * Every translatable attribute value of an element — the same set the
 * provider is allowed to translate (the shared attribute name list plus the
 * input value of the button-like input types).
 */
function translatableAttributeValues(element: Element): { name: string; value: string }[] {
  const values: { name: string; value: string }[] = []
  for (const name of TRANSLATABLE_ATTRIBUTE_NAMES) {
    const value = element.getAttribute(name)
    if (value !== null) values.push({ name, value })
  }
  if (
    element.localName.toLowerCase() === "input" &&
    TRANSLATABLE_INPUT_VALUE_TYPES.has((element.getAttribute("type") ?? "").toLowerCase())
  ) {
    const value = element.getAttribute("value")
    if (value !== null) values.push({ name: "value", value })
  }
  return values
}

/**
 * The text nodes and attribute holders of the page, shadow roots included.
 * The extension's own translation wrappers are skipped: they hold our text,
 * not the site's, and the regular cleanup removed them before this runs.
 */
function visitPage(
  root: HTMLElement,
  visit: {
    text?: (node: Text) => void
    element?: (element: Element) => void
  },
): void {
  // Shadow-aware: every element under `root`, including open shadow trees.
  const allElements = deepQueryAllSelector(root, () => true)

  // A TreeWalker does not cross a shadow boundary, so each shadow tree needs
  // its own walk. The shadow-aware element list tells us which trees exist;
  // the document tree itself is walked once.
  const scopes: (HTMLElement | ShadowRoot)[] = [root]
  for (const element of allElements) {
    if (element.shadowRoot) scopes.push(element.shadowRoot)
  }

  if (visit.text) {
    const onText = visit.text
    for (const scope of scopes) {
      const walker = root.ownerDocument.createTreeWalker(
        scope,
        NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
        {
          // REJECT prunes a wrapper's whole subtree, which is what "skip our
          // own wrapper" means; FILTER_SKIP would still descend into it.
          acceptNode: (node) =>
            isHTMLElement(node) && node.classList.contains(CONTENT_WRAPPER_CLASS)
              ? NodeFilter.FILTER_REJECT
              : node.nodeType === Node.TEXT_NODE
                ? NodeFilter.FILTER_ACCEPT
                : NodeFilter.FILTER_SKIP,
        },
      )
      let node = walker.nextNode()
      while (node) {
        onText(node as Text)
        node = walker.nextNode()
      }
    }
  }

  if (visit.element) {
    const onElement = visit.element
    for (const element of allElements) onElement(element)
  }
}

/**
 * How many copies of a value the page holds right now. Used to reconcile a
 * re-registration: a site that re-rendered its own source replaced the copies
 * written earlier, so a stale count would make the string look ambiguous.
 */
function countPageCopies(kind: "text" | "attr", name: string | undefined, value: string): number {
  // `document.body` is null before the parser has produced one: at
  // `document_start`, on `about:blank`, and in XML documents. There is no page
  // to count copies on, and visiting a null root would throw on its children.
  const root = document.body
  if (!root) return 0
  let count = 0
  if (kind === "text") {
    visitPage(root, {
      text: (node) => {
        if (node.data === value) count += 1
      },
    })
    return count
  }
  visitPage(root, {
    element: (element) => {
      if (element.getAttribute(name!) === value) count += 1
    },
  })
  return count
}

function registerEntry(
  kind: "text" | "attr",
  name: string | undefined,
  translated: string,
  original: string,
  runId: string,
): void {
  // A text original is never empty (only non-whitespace text nodes are
  // swapped). For an attribute, "" is meaningful: the attribute was absent.
  if (!original && kind === "text") return
  // A blanked fragment (the provider merged several source fragments and only
  // the first carries the words) has no text of its own; matching "" against
  // the page would hit every empty text node there is. The swap record still
  // restores it from its node reference.
  if (!translated.trim()) return

  const key = kind === "attr" ? attributeKey(name!, translated) : translated
  const restorable = countCodePoints(translated.trim()) >= RESIDUAL_MIN_TRANSLATED_LENGTH
  const prepared = prepareTranslationText(translated)

  let existing = entries.get(key)
  if (existing && countPageCopies(kind, name, translated) === 0) {
    // The copies this entry recorded are gone from the page (the site
    // re-rendered the region from its own source before re-translating it), so
    // the stale count would make the fresh string look ambiguous. Start over.
    entries.delete(key)
    forgetCopiesForKey(key)
    existing = undefined
  }

  if (existing) {
    // Re-insert so Map order keeps the LRU recency.
    entries.delete(key)
    if (existing.original === original) existing.count += 1
    // Two different originals for one string: we cannot know which one the
    // copy on the page stands for, so nothing is restored for it.
    else existing.ambiguous = true
    existing.restorable &&= restorable
    entries.set(key, existing)
  } else {
    entries.set(key, {
      kind,
      name,
      translated,
      original,
      count: 1,
      ambiguous: false,
      restorable,
      prepared,
    })
  }

  trackRunCopy(runId, key, 1)
  while (entries.size > RESIDUAL_MAX_ENTRIES) evictOldest()
}

/**
 * Record a translated text value we wrote into the site's own text node.
 * `runId` identifies the swap run, so a retranslation can drop the entries of
 * the run it replaces. Call BEFORE writing the value: the reconciliation
 * counts the page as it is without this new copy.
 */
export function registerResidualText(translated: string, original: string, runId: string): void {
  registerEntry("text", undefined, translated, original, runId)
}

/**
 * Record a translated attribute value we wrote onto the site's own element.
 * `original` is "" when the attribute was absent before (the restore removes
 * it again).
 */
export function registerResidualAttribute(
  name: string,
  translated: string,
  original: string,
  runId: string,
): void {
  registerEntry("attr", name, translated, original, runId)
}

/**
 * Whether this exact text is something WE wrote into the page (#173).
 *
 * A site that re-renders a region with `innerHTML = innerHTML` serializes the
 * translation we swapped in, so the rewritten nodes hold OUR text as their new
 * "source". Without this identity query the paragraph is translated a second
 * time (a short translation is not caught by the target-language check, which
 * refuses to detect languages on short input). The registry is the only place
 * that knows which strings are ours.
 *
 * Every entry counts — `entries` and the LRU-`evicted` report-only map — and
 * `restorable` is deliberately ignored: the 12-code-point floor only limits
 * what can be written back at shutdown, not what we wrote in the first place.
 * Comparison goes through `prepareTranslationText` on both sides, the same
 * normalization the rest of the text matching uses.
 */
export function isOwnWrittenText(text: string): boolean {
  const prepared = prepareTranslationText(text)
  if (!prepared) return false
  for (const entry of entries.values()) {
    if (entry.prepared === prepared) return true
  }
  for (const entry of evicted.values()) {
    if (entry.prepared === prepared) return true
  }
  return false
}

/**
 * Drop every entry a run registered — the retranslation path: the new
 * translation replaces the old one, so only the newest mapping may survive.
 */
export function dropResidualsForRun(runId: string): void {
  const runCopies = copiesByRun.get(runId)
  if (!runCopies) return
  for (const [key, copies] of runCopies) {
    const entry = entries.get(key)
    if (!entry) continue
    entry.count -= copies
    if (entry.count <= 0) entries.delete(key)
  }
  copiesByRun.delete(runId)
}

/**
 * Release ONE copy of an entry: the regular restore path already wrote the
 * original back, so this copy is not on the page any more — it must not be
 * restored (nor reported) again at shutdown.
 */
export function releaseResidualCopy(runId: string, translated: string, name?: string): void {
  const key = name === undefined ? translated : attributeKey(name, translated)
  // An evicted entry is gone from the restore map but may still be reportable;
  // restoring its copy means it must not be reported either.
  evicted.delete(key)
  const entry = entries.get(key)
  if (!entry) return
  const owned = copiesByRun.get(runId)?.get(key) ?? 0
  if (owned <= 0) return
  trackRunCopy(runId, key, -1)
  entry.count -= 1
  if (entry.count <= 0) entries.delete(key)
}

/**
 * Everything the page currently shows that we might have written, read in ONE
 * pass: text nodes and translatable attribute values, keyed by value. Every
 * caller that needs "what is on the page right now" reads it through here — a
 * per-entry rescan would make a route change (up to `RESIDUAL_MAX_ENTRIES`
 * entries) cost one full page walk per entry.
 */
function snapshotPage(root: HTMLElement): {
  textCopies: Map<string, Text[]>
  attributeCopies: Map<string, Element[]>
} {
  const textCopies = new Map<string, Text[]>()
  const attributeCopies = new Map<string, Element[]>()
  visitPage(root, {
    text: (node) => {
      const bucket = textCopies.get(node.data)
      if (bucket) bucket.push(node)
      else textCopies.set(node.data, [node])
    },
    element: (element) => {
      for (const { name, value } of translatableAttributeValues(element)) {
        const key = attributeKey(name, value)
        const bucket = attributeCopies.get(key)
        if (bucket) bucket.push(element)
        else attributeCopies.set(key, [element])
      }
    },
  })
  return { textCopies, attributeCopies }
}

/**
 * Drop the restore map at a same-document route change. Entries belong to the
 * route that produced them, so they are cleared: a string written on the old
 * route must never be restored into the new one.
 *
 * What survives is the EVIDENCE. A string the page still shows keeps no
 * mapping — it can never write anything — but it is counted as route residue,
 * so the next shutdown still tells the user "reload to get the original back"
 * instead of leaving our translation on the page with a clean conscience.
 *
 * That covers BOTH maps. `entries` still had a mapping and `evicted` had lost
 * one to the LRU cap, but a route change invalidates the mapping either way:
 * restoring across routes could write an old route's original into a string
 * the new route happens to share. So both become report-only here — the reason
 * to keep them is the same, and only `entries` is worth mentioning separately
 * because clearing it is what stops the cross-route write.
 */
export function clearResidualRegistry(): void {
  const root = document.body
  if (root && (entries.size > 0 || evicted.size > 0)) {
    const { textCopies, attributeCopies } = snapshotPage(root)
    // One pass over both maps: a route change invalidates every mapping, so
    // what matters is only whether the string is still visible.
    for (const entry of [...entries.values(), ...evicted.values()]) {
      const shown =
        entry.kind === "text"
          ? (textCopies.get(entry.translated)?.length ?? 0) > 0
          : (attributeCopies.get(attributeKey(entry.name!, entry.translated))?.length ?? 0) > 0
      if (shown) routeResidue += 1
    }
  }
  entries.clear()
  evicted.clear()
  copiesByRun.clear()
}

/**
 * Whether THIS shutdown should raise the residual toast. At most one toast per
 * page instance: a later round with new residue stays silent, as the user has
 * already been told.
 */
export function claimResidualToast(): boolean {
  if (toastShown) return false
  toastShown = true
  return true
}

/**
 * Restore what the site froze into the page and report what is left.
 *
 * `restored` counts the copies written back. `unresolved` counts the strings
 * that are STILL on the page but could not be restored: an ambiguous string, a
 * copy count that does not match the copies outstanding, a translation too
 * short to match safely, or an entry lost to the LRU cap. A string the regular
 * restore path already unwound is neither — it is no longer on the page.
 */
export function consumeResidualRegistry(): { restored: number; unresolved: number } {
  const pending = [...entries.values()]
  const reportOnly = [...evicted.values()]
  // Residue a route change reported earlier: no mapping left, only the count.
  const inheritedResidue = routeResidue
  routeResidue = 0
  entries.clear()
  evicted.clear()
  copiesByRun.clear()

  let restored = 0
  let unresolved = 0

  const root = document.body
  if (!root) {
    // No body to scan: nothing can be restored, but residue already known to
    // be on the page still has to be reported, or a shutdown at
    // `document_start` would swallow the warning.
    return { restored, unresolved: inheritedResidue }
  }

  if (pending.length === 0 && reportOnly.length === 0) {
    return { restored, unresolved: inheritedResidue }
  }

  const { textCopies, attributeCopies } = snapshotPage(root)

  for (const entry of pending) {
    const matching =
      entry.kind === "text"
        ? (textCopies.get(entry.translated) ?? [])
        : (attributeCopies.get(attributeKey(entry.name!, entry.translated)) ?? [])
    if (matching.length === 0) continue

    // Ambiguous (two different originals), unusable (too short), or a copy
    // count that does not line up: the string is still on the page but
    // restoring it could write a wrong original, so it is skipped and
    // reported instead.
    if (!entry.restorable || entry.ambiguous || matching.length !== entry.count) {
      unresolved += 1
      continue
    }

    for (const match of matching) {
      if (entry.kind === "text") {
        const node = match as Text
        if (node.data !== entry.translated) continue
        markExtensionDrivenCharacterData(node, entry.original)
        node.data = entry.original
        restored += 1
        continue
      }
      const element = match as Element
      // The same guard as the regular restore: the element must still be
      // connected and still hold exactly the value we wrote.
      if (!element.isConnected) continue
      if (element.getAttribute(entry.name!) !== entry.translated) continue
      if (entry.original === "") element.removeAttribute(entry.name!)
      else element.setAttribute(entry.name!, entry.original)
      restored += 1
    }
  }

  // Entries the LRU cap dropped: the mapping is gone, so a copy still on the
  // page stays unrestorable — report it, never touch it.
  for (const entry of reportOnly) {
    const present =
      entry.kind === "text"
        ? (textCopies.get(entry.translated)?.length ?? 0) > 0
        : (attributeCopies.get(attributeKey(entry.name!, entry.translated))?.length ?? 0) > 0
    if (present) unresolved += 1
  }

  return { restored, unresolved: unresolved + inheritedResidue }
}
