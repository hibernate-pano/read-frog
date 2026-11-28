import type { TransNode } from "@/types/dom"
import { MARK_ATTRIBUTES, NOTRANSLATE_CLASS } from "@/utils/constants/dom-labels"
import { createLogger } from "@/utils/logging/logger"
import {
  assertHtmlAttributeMarkerIntegrity,
  HTML_ATTRIBUTE_MARKER,
  HtmlAttributeMarkerIntegrityError,
} from "../html-attribute-markers"
import {
  sanitizeTranslatedHtml,
  TRANSLATED_HTML_FORBIDDEN_SOURCE_TAG_NAMES,
  TRANSLATED_HTML_INLINE_TAG_NAMES,
  type TranslatedHtmlSanitizerPolicy,
} from "./translation-html-sanitizer"

const log = createLogger("host/translate/dom/translation-html-attributes")

export const TRANSLATABLE_ATTRIBUTE_NAMES = new Set([
  "abbr",
  "alt",
  "aria-description",
  "aria-label",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
  "label",
  "placeholder",
  "title",
])

export const TRANSLATABLE_INPUT_VALUE_TYPES = new Set(["button", "reset", "submit"])
const SHOW_COMMENT = 128
const ELEMENT_NODE = 1

/**
 * What the sanitizer lets a provider emit: the translatable attribute names,
 * a legal input `value`, and the attribute marker it must hand back. Every
 * other attribute is stripped and reattached from the source afterwards.
 */
const TRANSLATED_HTML_ALLOWED_ATTRIBUTE_NAMES: ReadonlySet<string> = new Set([
  ...TRANSLATABLE_ATTRIBUTE_NAMES,
  "value",
  HTML_ATTRIBUTE_MARKER,
])

// Element identity attributes, mirroring the in-place swap alignment:
// reattaching source attributes by position would cross-bind text onto the
// wrong element if same-tag siblings moved, so the model's own answer must
// agree on these values before any positional binding happens.
const LEGACY_IDENTITY_ATTRIBUTE_NAMES = ["href", "src", "id"] as const

let hasLoggedLegacyPositionalBindingFailure = false

interface AttributeSnapshot {
  attribute: Attr
  localName: string
  name: string
  namespaceURI: string | null
  value: string
}

interface ElementAttributeSnapshot {
  attributes: AttributeSnapshot[]
  tagName: string
  translatableAttributes: AttributeSnapshot[]
  translatableAttributeNames: Set<string>
}

export interface ProtectedTranslationHtml {
  comparisonSourceHtml: string
  hasPlaceholders: boolean
  legacyRequestHtml: string
  normalizeForComparison: (html: string) => string
  requestHtml: string
  restore: (translatedHtml: string) => string
  restoreLegacy: (translatedHtml: string) => string
  sourceHtml: string
}

function isTranslatableAttribute(element: Element, attributeName: string): boolean {
  const normalizedName = attributeName.toLowerCase()
  if (TRANSLATABLE_ATTRIBUTE_NAMES.has(normalizedName)) return true

  if (normalizedName !== "value" || element.localName.toLowerCase() !== "input") {
    return false
  }

  const inputType = (element.getAttribute("type") ?? "text").toLowerCase()
  return TRANSLATABLE_INPUT_VALUE_TYPES.has(inputType)
}

function removeAttribute(element: Element, attribute: AttributeSnapshot): void {
  if (attribute.namespaceURI) {
    element.removeAttributeNS(attribute.namespaceURI, attribute.localName)
  } else {
    element.removeAttribute(attribute.name)
  }
}

function restoreAttribute(element: Element, attribute: AttributeSnapshot): void {
  const clonedAttribute = attribute.attribute.cloneNode() as Attr
  if (clonedAttribute.namespaceURI) {
    element.setAttributeNodeNS(clonedAttribute)
  } else {
    // setAttribute rejects parser-valid framework syntax such as `@click`.
    // Reattaching a cloned Attr preserves those names without reparsing them.
    element.setAttributeNode(clonedAttribute)
  }
}

function getAllElements(root: DocumentFragment | Element): Element[] {
  const elements: Element[] = []

  for (const child of root.childNodes) {
    if (child.nodeType !== ELEMENT_NODE) continue
    const element = child as Element
    elements.push(element)

    if (element.localName === "template" && "content" in element) {
      elements.push(...getAllElements((element as HTMLTemplateElement).content))
    } else {
      elements.push(...getAllElements(element))
    }
  }

  return elements
}

function getElementsWithAttribute(
  root: DocumentFragment | Element,
  attributeName: string,
): Element[] {
  return getAllElements(root).filter((element) => element.hasAttribute(attributeName))
}

/**
 * The sanitizer's tag allowlist: what this run actually rendered, minus
 * elements that carry behavior rather than prose, plus the fixed inline set a
 * translation may add by itself.
 */
function createSanitizerAllowedTagNames(root: DocumentFragment): ReadonlySet<string> {
  const allowedTags = new Set<string>(TRANSLATED_HTML_INLINE_TAG_NAMES)

  getAllElements(root).forEach((element) => {
    const tagName = element.localName.toLowerCase()
    if (TRANSLATED_HTML_FORBIDDEN_SOURCE_TAG_NAMES.has(tagName)) return
    allowedTags.add(tagName)
  })

  return allowedTags
}

/** Drop marker attributes a provider invented; used when the source had none. */
function stripMarkerAttributes(root: DocumentFragment): void {
  getAllElements(root).forEach((element) => element.removeAttribute(HTML_ATTRIBUTE_MARKER))
}

/**
 * A provider may wrap a translation in `<a>`; the sanitizer already removes
 * its href, and a link without a destination is noise. Keep the words, drop
 * the element. Source anchors got their href reattached above, so they stay.
 */
function unwrapAnchorsWithoutHref(root: DocumentFragment): void {
  getAllElements(root)
    .filter((element) => element.localName === "a" && !element.hasAttribute("href"))
    .forEach((element) => element.replaceWith(...element.childNodes))
}

/**
 * Reattach the source element's attributes after sanitizing: translated
 * values for translatable attributes win when the provider supplied them,
 * source values fill the rest.
 */
function restoreSourceAttributes(source: Element, target: Element): void {
  Array.from(source.attributes).forEach((attribute) => {
    const name = attribute.name.toLowerCase()
    if (isTranslatableAttribute(source, name)) {
      const hasTranslatedAttribute = attribute.namespaceURI
        ? target.hasAttributeNS(attribute.namespaceURI, attribute.localName)
        : target.hasAttribute(attribute.name)
      if (!hasTranslatedAttribute) restoreAttribute(target, snapshotAttribute(attribute))
      return
    }

    restoreAttribute(target, snapshotAttribute(attribute))
  })
}

/**
 * Legacy positional binding: only when the provider's answer still lines up
 * with the source — same tags in document order, and the same `href`/`src`/`id`
 * values wherever either side has one — are source attributes reattached.
 * Anything else means the alignment cannot be trusted, so the answer is
 * rendered without source attributes.
 */
function bindLegacySourceAttributes(
  sourceElements: readonly Element[],
  rawElements: readonly Element[],
  outputElements: readonly Element[],
): boolean {
  if (
    sourceElements.length !== rawElements.length ||
    sourceElements.length !== outputElements.length
  ) {
    return false
  }

  for (let index = 0; index < sourceElements.length; index += 1) {
    const sourceElement = sourceElements[index]!
    const tagName = sourceElement.localName.toLowerCase()
    if (rawElements[index]!.localName.toLowerCase() !== tagName) return false
    if (outputElements[index]!.localName.toLowerCase() !== tagName) return false

    for (const name of LEGACY_IDENTITY_ATTRIBUTE_NAMES) {
      if (sourceElement.getAttribute(name) !== rawElements[index]!.getAttribute(name)) {
        return false
      }
    }
  }

  for (let index = 0; index < sourceElements.length; index += 1) {
    restoreSourceAttributes(sourceElements[index]!, outputElements[index]!)
  }

  return true
}

function logLegacyPositionalBindingFailureOnce(): void {
  if (hasLoggedLegacyPositionalBindingFailure) return
  hasLoggedLegacyPositionalBindingFailure = true
  log.warn("Legacy translated HTML no longer lines up with the source; dropping source attributes")
}

function normalizeHtmlForComparison(html: string, ownerDoc: Document): string {
  const template = ownerDoc.createElement("template")
  template.innerHTML = html

  getAllElements(template.content).forEach((element) => {
    const attributes = Array.from(element.attributes).sort((left, right) => {
      const leftKey = `${left.namespaceURI ?? ""}:${left.name}`
      const rightKey = `${right.namespaceURI ?? ""}:${right.name}`
      return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0
    })
    attributes.forEach((attribute) => element.removeAttributeNode(attribute))
    attributes.forEach((attribute) => {
      if (attribute.namespaceURI) {
        element.setAttributeNodeNS(attribute)
      } else {
        element.setAttributeNode(attribute)
      }
    })
  })

  return template.innerHTML
}

function replaceCommentsWithSpaces(root: DocumentFragment, ownerDoc: Document): void {
  const walker = ownerDoc.createTreeWalker(root, SHOW_COMMENT)
  const comments: Comment[] = []
  let currentNode = walker.nextNode()

  while (currentNode) {
    comments.push(currentNode as Comment)
    currentNode = walker.nextNode()
  }

  comments.forEach((comment) => comment.replaceWith(ownerDoc.createTextNode(" ")))

  root.querySelectorAll("template").forEach((element) => {
    if ("content" in element) {
      replaceCommentsWithSpaces(element.content, ownerDoc)
    }
  })
}

function serializeTextNode(node: Text, ownerDoc: Document): string {
  const encoder = ownerDoc.createElement("div")
  encoder.textContent = node.textContent
  return encoder.innerHTML
}

function cloneAndCleanNodes(nodes: readonly TransNode[], ownerDoc: Document): HTMLTemplateElement {
  const template = ownerDoc.createElement("template")
  template.innerHTML = nodes
    .map((node) =>
      node.nodeType === Node.TEXT_NODE
        ? serializeTextNode(node as Text, ownerDoc)
        : (node as HTMLElement).outerHTML,
    )
    .join("")

  // Template contents are inert: parsing custom elements here does not run
  // their constructors or lifecycle callbacks.
  replaceCommentsWithSpaces(template.content, ownerDoc)
  getAllElements(template.content).forEach((element) => {
    MARK_ATTRIBUTES.forEach((attributeName) => element.removeAttribute(attributeName))
  })

  return template
}

function snapshotAttribute(attribute: Attr): AttributeSnapshot {
  return {
    attribute: attribute.cloneNode() as Attr,
    localName: attribute.localName,
    name: attribute.name,
    namespaceURI: attribute.namespaceURI,
    value: attribute.value,
  }
}

function stripUnexpectedAttributes(
  element: Element,
  allowedTranslatableAttributes?: ReadonlySet<string>,
): void {
  Array.from(element.attributes).forEach((attribute) => {
    const normalizedName = attribute.name.toLowerCase()
    const shouldKeep = allowedTranslatableAttributes
      ? allowedTranslatableAttributes.has(normalizedName)
      : isTranslatableAttribute(element, normalizedName)

    if (!shouldKeep) {
      element.removeAttributeNode(attribute)
    }
  })
}

/**
 * `noTranslateSelector` names elements whose text must reach the provider
 * untranslated (inline atoms such as formulas and inline code). They go out
 * marked `class="notranslate" translate="no"`, which HTML translators honor,
 * and `restore` puts their original attributes back.
 */
export function protectTranslationHtmlAttributes(
  nodes: readonly TransNode[],
  ownerDoc: Document,
  noTranslateSelector: string | null = null,
): ProtectedTranslationHtml {
  const container = cloneAndCleanNodes(nodes, ownerDoc)
  const sourceHtml = container.innerHTML
  const comparisonSourceHtml = normalizeHtmlForComparison(sourceHtml, ownerDoc)
  const sanitizerPolicy: TranslatedHtmlSanitizerPolicy = {
    // Both restore paths sanitize before anything else touches the answer, so
    // the allowlist is computed once from the clone of the source run.
    allowedTags: createSanitizerAllowedTagNames(container.content),
    allowedAttributes: TRANSLATED_HTML_ALLOWED_ATTRIBUTE_NAMES,
  }
  const snapshots = new Map<string, ElementAttributeSnapshot>()
  // Pristine copy of the source run for positional attribute binding; the
  // legacy container below exists only to rename page-owned markers.
  const sourceContainer = ownerDoc.createElement("template")
  sourceContainer.innerHTML = sourceHtml
  const legacyContainer = ownerDoc.createElement("template")
  legacyContainer.innerHTML = sourceHtml
  const legacyMarkerSnapshots = new Map<string, { value: string }>()

  getElementsWithAttribute(legacyContainer.content, HTML_ATTRIBUTE_MARKER).forEach((element) => {
    const markerId = `rf-page-${legacyMarkerSnapshots.size}`
    legacyMarkerSnapshots.set(markerId, {
      value: element.getAttribute(HTML_ATTRIBUTE_MARKER) ?? "",
    })
    element.setAttribute(HTML_ATTRIBUTE_MARKER, markerId)
  })
  const legacyRequestHtml = legacyContainer.innerHTML

  getAllElements(container.content).forEach((element) => {
    const attributes = Array.from(element.attributes)
    const translatableAttributes = attributes
      .filter((attribute) => isTranslatableAttribute(element, attribute.name))
      .map(snapshotAttribute)
    const translatableAttributeNames = new Set(
      translatableAttributes.map((attribute) => attribute.name.toLowerCase()),
    )
    const protectedAttributes = attributes
      .filter((attribute) => !translatableAttributeNames.has(attribute.name.toLowerCase()))
      .map(snapshotAttribute)
    const isNoTranslateElement =
      noTranslateSelector !== null && element.matches(noTranslateSelector)

    if (protectedAttributes.length === 0) {
      // Unmarked elements are stripped back to their translatable attributes
      // on restore, so this request-only marker never reaches the page.
      if (isNoTranslateElement) element.setAttribute("translate", "no")
      return
    }

    const markerId = String(snapshots.size)
    const preserveNotranslateClass =
      isNoTranslateElement ||
      protectedAttributes.some(
        (attribute) =>
          attribute.name.toLowerCase() === "class" &&
          attribute.value.split(/\s+/).includes(NOTRANSLATE_CLASS),
      )
    const preserveTranslateNo =
      isNoTranslateElement ||
      protectedAttributes.some(
        (attribute) =>
          attribute.name.toLowerCase() === "translate" && attribute.value.toLowerCase() === "no",
      )

    protectedAttributes.forEach((attribute) => removeAttribute(element, attribute))
    if (preserveNotranslateClass) {
      element.setAttribute("class", NOTRANSLATE_CLASS)
    }
    if (preserveTranslateNo) {
      element.setAttribute("translate", "no")
    }
    element.setAttribute(HTML_ATTRIBUTE_MARKER, markerId)

    snapshots.set(markerId, {
      attributes: protectedAttributes,
      tagName: element.localName.toLowerCase(),
      translatableAttributes,
      translatableAttributeNames,
    })
  })

  const requestHtml = container.innerHTML

  return {
    comparisonSourceHtml,
    hasPlaceholders: snapshots.size > 0,
    legacyRequestHtml,
    normalizeForComparison: (html) => normalizeHtmlForComparison(html, ownerDoc),
    requestHtml,
    sourceHtml,
    restore(translatedHtml: string): string {
      if (translatedHtml === "") return translatedHtml

      if (snapshots.size === 0) {
        // No source attributes to protect, but the answer still reaches
        // innerHTML: sanitize it, and drop markers a provider invented.
        const template = ownerDoc.createElement("template")
        template.innerHTML = sanitizeTranslatedHtml(translatedHtml, sanitizerPolicy, ownerDoc)
        stripMarkerAttributes(template.content)
        unwrapAnchorsWithoutHref(template.content)
        return template.innerHTML
      }

      assertHtmlAttributeMarkerIntegrity(requestHtml, translatedHtml)

      const sanitizedHtml = sanitizeTranslatedHtml(translatedHtml, sanitizerPolicy, ownerDoc)
      // Sanitizing can remove a marked element (a marker moved onto a script,
      // for instance). The marker protocol is only meaningful when all markers
      // survived, so re-assert before reattaching anything.
      assertHtmlAttributeMarkerIntegrity(requestHtml, sanitizedHtml)

      const template = ownerDoc.createElement("template")
      template.innerHTML = sanitizedHtml
      const markedElements = getElementsWithAttribute(template.content, HTML_ATTRIBUTE_MARKER)
      const markedElementSet = new Set(markedElements)
      const restoredIds = new Set<string>()

      for (const element of markedElements) {
        const markerId = element.getAttribute(HTML_ATTRIBUTE_MARKER)
        const snapshot = markerId === null ? undefined : snapshots.get(markerId)
        if (markerId === null || !snapshot) {
          throw new HtmlAttributeMarkerIntegrityError("unknown-output-marker", markerId ?? "")
        }
        if (restoredIds.has(markerId)) {
          throw new HtmlAttributeMarkerIntegrityError("duplicate-output-marker", markerId)
        }
        if (element.localName.toLowerCase() !== snapshot.tagName) {
          throw new HtmlAttributeMarkerIntegrityError(
            "wrong-output-tag",
            markerId,
            snapshot.tagName,
            element.localName.toLowerCase(),
          )
        }

        stripUnexpectedAttributes(element, snapshot.translatableAttributeNames)
        snapshot.attributes.forEach((attribute) => restoreAttribute(element, attribute))
        snapshot.translatableAttributes.forEach((attribute) => {
          const hasTranslatedAttribute = attribute.namespaceURI
            ? element.hasAttributeNS(attribute.namespaceURI, attribute.localName)
            : element.hasAttribute(attribute.name)
          if (!hasTranslatedAttribute) restoreAttribute(element, attribute)
        })
        restoredIds.add(markerId)
      }

      if (restoredIds.size !== snapshots.size) {
        const missingMarkerId = [...snapshots.keys()].find((id) => !restoredIds.has(id)) ?? ""
        throw new HtmlAttributeMarkerIntegrityError("missing-output-marker", missingMarkerId)
      }

      getAllElements(template.content).forEach((element) => {
        if (!markedElementSet.has(element)) {
          stripUnexpectedAttributes(element)
        }
      })
      unwrapAnchorsWithoutHref(template.content)

      return template.innerHTML
    },
    restoreLegacy(translatedHtml: string): string {
      if (translatedHtml === "") return translatedHtml

      const template = ownerDoc.createElement("template")
      template.innerHTML = sanitizeTranslatedHtml(translatedHtml, sanitizerPolicy, ownerDoc)

      // Page-owned `data-rf-attr` values travelled as `rf-page-N`; map the
      // ones that came back, drop markers the provider invented. This never
      // throws: legacy is the fallback path for answers that already broke the
      // marker protocol, and the user must not see an error for it.
      getElementsWithAttribute(template.content, HTML_ATTRIBUTE_MARKER).forEach((element) => {
        const markerId = element.getAttribute(HTML_ATTRIBUTE_MARKER)
        const snapshot = markerId === null ? undefined : legacyMarkerSnapshots.get(markerId)
        if (snapshot) {
          element.setAttribute(HTML_ATTRIBUTE_MARKER, snapshot.value)
        } else {
          element.removeAttribute(HTML_ATTRIBUTE_MARKER)
        }
      })

      // Source attributes come back only by position, and only when the
      // provider's own answer still matches the source's tag sequence and
      // href/src/id values; otherwise the translation is rendered without them.
      const sourceElements = getAllElements(sourceContainer.content)
      const rawTemplate = ownerDoc.createElement("template")
      rawTemplate.innerHTML = translatedHtml
      const rawElements = getAllElements(rawTemplate.content)
      const outputElements = getAllElements(template.content)
      if (!bindLegacySourceAttributes(sourceElements, rawElements, outputElements)) {
        logLegacyPositionalBindingFailureOnce()
      }
      unwrapAnchorsWithoutHref(template.content)

      return template.innerHTML
    },
  }
}
