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
 * True when `html` may be assigned to `innerHTML` as-is. Named as an assertion
 * because a `true` result is the assertion holding: no active-content element,
 * no `on*` handler, no `srcdoc`, and no script-bearing URL in any attribute.
 * Used as the last line of defense at the render point, after sanitizing.
 */
export function assertNoActiveContent(html: string, ownerDoc: Document): boolean {
  const template = ownerDoc.createElement("template")
  template.innerHTML = html

  for (const element of collectElements(template.content)) {
    if (TRANSLATED_HTML_ACTIVE_CONTENT_TAG_NAMES.has(element.localName.toLowerCase())) {
      return false
    }

    for (const attribute of Array.from(element.attributes)) {
      const attributeName = attribute.name.toLowerCase()
      if (attributeName.startsWith("on") || attributeName === "srcdoc") return false
      if (hasScriptUrl(attribute.value)) return false
    }
  }

  return true
}
