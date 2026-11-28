import DOMPurify from "dompurify"
import { createLogger } from "@/utils/logging/logger"

const log = createLogger("host/translate/dom/translation-html-sanitizer")

/**
 * What a provider's translated HTML may contain for one page-translation
 * request. The caller derives it from the source run — never from the
 * provider's answer — so the model can only rearrange markup the page already
 * had, plus the fixed inline set below.
 */
export interface TranslatedHtmlSanitizerPolicy {
  /** The source run's own tags, plus `TRANSLATED_HTML_INLINE_TAG_NAMES`. */
  allowedTags: ReadonlySet<string>
  /** Translatable attributes plus the attribute marker; everything else is stripped. */
  allowedAttributes: ReadonlySet<string>
}

/**
 * Elements that carry script, navigation or page-wide side effects rather
 * than prose. A provider answer containing one is never rendered as HTML at
 * the fallback render point, whatever the sanitizer let through.
 */
export const TRANSLATED_HTML_ACTIVE_CONTENT_TAG_NAMES: ReadonlySet<string> = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "link",
  "meta",
  "base",
  "form",
  "textarea",
  "select",
  "button",
])

/**
 * Source tags that are dropped from the allowlist even when the source run
 * contains one: the provider controls their contents, so script, style and
 * document-level or embedded elements must not survive no matter what the
 * source had. `button`, `select` and `textarea` are translatable inline
 * content and are only removed when the provider invents them.
 */
export const TRANSLATED_HTML_FORBIDDEN_SOURCE_TAG_NAMES: ReadonlySet<string> = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "link",
  "meta",
  "base",
  "form",
])

/**
 * Attribute-less inline formatting a translation may add on its own: a
 * provider rephrasing `Hello <b>world</b>` with `<em>` emphasis is normal, and
 * none of these can carry a destination or behavior.
 */
export const TRANSLATED_HTML_INLINE_TAG_NAMES: ReadonlySet<string> = new Set([
  "b",
  "strong",
  "i",
  "em",
  "u",
  "s",
  "code",
  "br",
  "wbr",
])

/**
 * Elements whose *content* goes with them when they are removed. Formatting
 * elements such as `button` are deliberately absent: their text is prose and
 * is hoisted so the translation keeps its words.
 */
const FORBID_CONTENT_TAG_NAMES = [
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "link",
  "meta",
  "base",
  "noscript",
  "noembed",
  "noframes",
  "plaintext",
  "xmp",
  "title",
  "template",
]

// DOMPurify drops a document whose only root element is a `template` (its
// parser roots the fragment at `<body>`), and translated runs can legitimately
// start with one. Sanitizing inside a disposable custom-element wrapper keeps
// the parse ordinary; the wrapper is stripped again below.
const SANITIZER_ROOT_TAG_NAME = "rf-translation-sanitizer-root"

const ELEMENT_NODE = 1

function collectElements(root: DocumentFragment | Element): Element[] {
  const elements: Element[] = []

  for (const child of root.childNodes) {
    if (child.nodeType !== ELEMENT_NODE) continue
    const element = child as Element
    elements.push(element)

    if (element.localName === "template" && "content" in element) {
      elements.push(...collectElements((element as HTMLTemplateElement).content))
    } else {
      elements.push(...collectElements(element))
    }
  }

  return elements
}

function getPlainText(html: string, ownerDoc: Document): string {
  const template = ownerDoc.createElement("template")
  template.innerHTML = html
  return template.content.textContent ?? ""
}

/**
 * Serialize text so the caller can render it through innerHTML without any of
 * it being parsed as markup.
 */
function escapeHtmlText(text: string, ownerDoc: Document): string {
  const encoder = ownerDoc.createElement("div")
  encoder.textContent = text
  return encoder.innerHTML
}

function sanitizeFragment(
  html: string,
  policy: TranslatedHtmlSanitizerPolicy,
  ownerDoc: Document,
): string {
  const allowedTags = new Set(policy.allowedTags)
  allowedTags.add(SANITIZER_ROOT_TAG_NAME)

  const sanitized = DOMPurify.sanitize(
    `<${SANITIZER_ROOT_TAG_NAME}>${html}</${SANITIZER_ROOT_TAG_NAME}>`,
    {
      ALLOWED_TAGS: [...allowedTags],
      ALLOWED_ATTR: [...policy.allowedAttributes],
      // The explicit lists above are the whole allowlist: no blanket data-* or
      // aria-* pass-through.
      ALLOW_ARIA_ATTR: false,
      ALLOW_DATA_ATTR: false,
      KEEP_CONTENT: true,
      FORBID_CONTENTS: FORBID_CONTENT_TAG_NAMES,
      CUSTOM_ELEMENT_HANDLING: {
        // Framework components (mjx-container, KaTeX wrappers, page widgets)
        // are real page markup; allow exactly the tags the source run had.
        tagNameCheck: (tagName: string) => allowedTags.has(tagName.toLowerCase()),
        attributeNameCheck: () => false,
        allowCustomizedBuiltInElements: false,
      },
    },
  )

  const template = ownerDoc.createElement("template")
  template.innerHTML = sanitized
  const root = template.content.firstElementChild
  if (!root || root.localName !== SANITIZER_ROOT_TAG_NAME) {
    // The wrapper is ours and always allowed; reaching this means DOMPurify
    // refused the document. Fail closed on plain text rather than pass markup.
    return escapeHtmlText(getPlainText(html, ownerDoc), ownerDoc)
  }

  // `value` is only translatable on the input types the protection layer
  // exposes; the source run decides per element, and everything else must not
  // smuggle a value attribute back in.
  collectElements(root).forEach((element) => {
    if (element.localName !== "input" && element.hasAttribute("value")) {
      element.removeAttribute("value")
    }
  })

  return root.innerHTML
}

/**
 * Sanitize a provider's translated HTML before it may reach `innerHTML`.
 *
 * Only the source run's tags and translatable attributes survive; scripts,
 * styles, frames, event handlers, URLs and every other attribute the model
 * invents are removed. `data-rf-attr` is kept because the attribute-marker
 * protocol reattaches trusted source attributes through it after this call.
 *
 * Empty-text guard: when sanitizing erases all visible text from an answer
 * that had some, the raw text is rendered as escaped plain text instead of an
 * empty wrapper.
 */
export function sanitizeTranslatedHtml(
  html: string,
  policy: TranslatedHtmlSanitizerPolicy,
  ownerDoc: Document,
): string {
  if (html === "") return html

  if (!DOMPurify.isSupported) {
    // No DOM to sanitize with: keep the words, drop all markup.
    log.warn("DOMPurify is unsupported here; rendering translated HTML as plain text")
    return escapeHtmlText(getPlainText(html, ownerDoc), ownerDoc)
  }

  const sanitizedHtml = sanitizeFragment(html, policy, ownerDoc)
  if (getPlainText(sanitizedHtml, ownerDoc).trim() !== "") return sanitizedHtml

  const sourcePlainText = getPlainText(html, ownerDoc)
  if (sourcePlainText.trim() === "") return sanitizedHtml
  return escapeHtmlText(sourcePlainText, ownerDoc)
}

function hasScriptUrl(value: string): boolean {
  // Browsers ignore ASCII whitespace and control characters inside a scheme.
  let compact = ""
  for (const character of value.toLowerCase()) {
    const code = character.codePointAt(0) ?? 0
    if (code > 0x20 && code !== 0x7f) compact += character
  }

  return (
    compact.includes("javascript:") ||
    compact.includes("vbscript:") ||
    compact.includes("data:text/html")
  )
}

/**
 * Attribute names through which a browser executes script or loads a URL as a
 * document or script. Only these are scanned for a script URL: the same
 * literal appearing in prose-bearing attributes such as `title`, `alt`, `value`
 * or `aria-*` is text, not a destination, and must not degrade the answer to
 * plain text.
 *
 * This is a security list, so membership is judged by the browser's execution
 * surface, not by whether a value looks like a URL. Deliberately absent:
 * - `ping` only reports a navigation; it never executes its value.
 * - `cite`, `usemap` and `longdesc` are not execution surfaces.
 * - `manifest`, `link rel="icon"` and meta refresh only exist on
 *   document-level or forbidden tags (`html`, `link`, `meta`), which the
 *   allowlist never keeps.
 */
const URL_ATTRIBUTE_NAMES: ReadonlySet<string> = new Set([
  "href",
  "src",
  "xlink:href",
  "srcset",
  "action",
  "formaction",
  "poster",
  "data",
  "background",
])

const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink"

/**
 * The name an attribute is judged and matched by. SVG's `xlink:href` parses
 * into the XLink namespace with localName `href`, so it is named by the
 * prefix-qualified form browsers serialize; everything else uses its own
 * lowercased qualified name.
 */
function getActiveAttributeName(attribute: Attr): string {
  if (attribute.namespaceURI === XLINK_NAMESPACE && attribute.localName.toLowerCase() === "href") {
    return "xlink:href"
  }
  return attribute.name.toLowerCase()
}

function isActiveAttribute(attribute: Attr, attributeName: string): boolean {
  if (attributeName.startsWith("on") || attributeName === "srcdoc") return true
  return URL_ATTRIBUTE_NAMES.has(attributeName) && hasScriptUrl(attribute.value)
}

/**
 * The one place the trusted-attribute key format is defined: lowercased tag
 * name, lowercased attribute name, verbatim attribute value, joined by `|`.
 * The value is kept as parsed (never lowercased) so two attributes that differ
 * only by case cannot share a key.
 */
function createActiveAttributeTriple(
  tagName: string,
  attributeName: string,
  value: string,
): string {
  return `${tagName.toLowerCase()}|${attributeName.toLowerCase()}|${value}`
}

const NO_TRUSTED_SOURCE_ATTRIBUTES: ReadonlySet<string> = new Set()

/**
 * The active attributes the source run itself carried, as trusted triples.
 * A source page may legitimately hold `onclick="go()"` or
 * `href="javascript:void(0)"`; those are the page's own behavior, and
 * reattaching them during restore is not the provider smuggling anything in.
 * The provider's answer is matched against this set, so an attribute only
 * survives the render-point guard when tag, name and value all came from the
 * source — moving a handler to another element or changing its value does not.
 */
export function buildSourceActiveAttributeTriples(
  sourceHtml: string,
  ownerDoc: Document,
): ReadonlySet<string> {
  const template = ownerDoc.createElement("template")
  template.innerHTML = sourceHtml

  const triples = new Set<string>()
  for (const element of collectElements(template.content)) {
    const tagName = element.localName.toLowerCase()
    for (const attribute of Array.from(element.attributes)) {
      const attributeName = getActiveAttributeName(attribute)
      if (!isActiveAttribute(attribute, attributeName)) continue
      triples.add(createActiveAttributeTriple(tagName, attributeName, attribute.value))
    }
  }

  return triples
}

/**
 * True when `html` may be assigned to `innerHTML` as-is. Named as an assertion
 * because a `true` result is the assertion holding: no active-content element,
 * and no `on*` handler, `srcdoc`, or script-bearing URL attribute that is not
 * one of the source run's own (`trustedSourceAttributes`, built by
 * `buildSourceActiveAttributeTriples`). Omitted means an empty set, so every
 * active attribute is rejected. Used as the last line of defense at the render
 * point, after sanitizing.
 */
export function assertNoActiveContent(
  html: string,
  ownerDoc: Document,
  trustedSourceAttributes: ReadonlySet<string> = NO_TRUSTED_SOURCE_ATTRIBUTES,
): boolean {
  const template = ownerDoc.createElement("template")
  template.innerHTML = html

  for (const element of collectElements(template.content)) {
    const tagName = element.localName.toLowerCase()
    if (TRANSLATED_HTML_ACTIVE_CONTENT_TAG_NAMES.has(tagName)) {
      return false
    }

    for (const attribute of Array.from(element.attributes)) {
      const attributeName = getActiveAttributeName(attribute)
      if (!isActiveAttribute(attribute, attributeName)) continue
      if (
        trustedSourceAttributes.has(
          createActiveAttributeTriple(tagName, attributeName, attribute.value),
        )
      ) {
        continue
      }
      return false
    }
  }

  return true
}
