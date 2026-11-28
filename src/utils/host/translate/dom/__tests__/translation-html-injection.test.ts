// @vitest-environment jsdom
// S1 — the model's answer is untrusted HTML. These tests drive the two
// restore paths the page-translation pipeline actually uses and assert that
// no active content survives them.
import type { TransNode } from "@/types/dom"
import { describe, expect, it } from "vitest"
import { isHtmlAttributeMarkerIntegrityError } from "../../html-attribute-markers"
import {
  protectTranslationHtmlAttributes,
  type ProtectedTranslationHtml,
} from "../translation-html-attributes"
import {
  assertNoActiveContent,
  buildSourceActiveAttributeTriples,
  sanitizeTranslatedHtml,
} from "../translation-html-sanitizer"

function createNodes(html: string): TransNode[] {
  const container = document.createElement("div")
  container.innerHTML = html
  return Array.from(container.childNodes).filter(
    (node): node is TransNode => node.nodeType === Node.TEXT_NODE || node instanceof HTMLElement,
  )
}

/**
 * The same routing `createPageTranslationRequest` performs: marker-less runs
 * go straight to the legacy path, and an answer that breaks the marker
 * protocol falls back to it.
 */
function restoreLikeProduction(
  protectedHtml: ProtectedTranslationHtml,
  translatedHtml: string,
): string {
  if (!protectedHtml.hasPlaceholders) return protectedHtml.restoreLegacy(translatedHtml)

  try {
    return protectedHtml.restore(translatedHtml)
  } catch (error) {
    if (!isHtmlAttributeMarkerIntegrityError(error)) throw error
    return protectedHtml.restoreLegacy(translatedHtml)
  }
}

function render(html: string): HTMLDivElement {
  const container = document.createElement("div")
  container.innerHTML = html
  return container
}

function injectedFlag(name: string): unknown {
  return (window as unknown as Record<string, unknown>)[name]
}

describe("S1 model-output injection surface", () => {
  it("strips an image with an inline error handler from the translation", () => {
    const protectedHtml = protectTranslationHtmlAttributes(
      createNodes("Hello <b>bold</b> world"),
      document,
    )

    const restored = restoreLikeProduction(
      protectedHtml,
      `你好 <b>粗体</b> <img src=x onerror="window.__s1=1"> 世界`,
    )
    const container = render(restored)

    expect(container.querySelector("img")).toBeNull()
    expect(restored.toLowerCase()).not.toContain("onerror")
    expect(container.textContent).toContain("你好")
    expect(container.textContent).toContain("世界")
    expect(injectedFlag("__s1")).toBeUndefined()
  })

  it("drops style and script elements instead of rendering their contents", () => {
    const protectedHtml = protectTranslationHtmlAttributes(
      createNodes("Hello <b>bold</b> world"),
      document,
    )

    const restored = restoreLikeProduction(
      protectedHtml,
      `<style>.x{display:none}</style>译文<script>window.__s2=1</script>`,
    )
    const container = render(restored)

    expect(container.querySelector("style")).toBeNull()
    expect(container.querySelector("script")).toBeNull()
    expect(container.textContent).toContain("译文")
    expect(container.textContent).not.toContain("display:none")
    expect(container.textContent).not.toContain("__s2")
    expect(injectedFlag("__s2")).toBeUndefined()
  })

  it("sanitizes the marker-restore path and keeps source attributes intact", () => {
    const protectedHtml = protectTranslationHtmlAttributes(
      createNodes(`<a class="c" href="https://example.com/a">link</a> 与 <b>bold</b>`),
      document,
    )
    expect(protectedHtml.hasPlaceholders).toBe(true)

    const restored = restoreLikeProduction(
      protectedHtml,
      `<a data-rf-attr="0" class="evil">链接</a> 与 <b>粗体</b> <img src=x onerror="window.__s3=1"><style>.y{display:none}</style>`,
    )
    const container = render(restored)
    const link = container.querySelector("a")

    expect(link?.className).toBe("c")
    expect(link?.getAttribute("href")).toBe("https://example.com/a")
    expect(container.querySelector("img")).toBeNull()
    expect(container.querySelector("style")).toBeNull()
    expect(container.textContent).toContain("链接")
    expect(injectedFlag("__s3")).toBeUndefined()
  })

  it("keeps translated markup and attributes on a faithful answer (M2 does not regress)", () => {
    const protectedHtml = protectTranslationHtmlAttributes(
      createNodes(
        `<b>Bold</b> <a class="c" href="https://example.com/x" title="T">link</a> <code>code</code>`,
      ),
      document,
    )

    const restored = restoreLikeProduction(
      protectedHtml,
      `<b>粗体</b> <a data-rf-attr="0" title="标题">链接</a> <code>代码</code>`,
    )
    const container = render(restored)
    const link = container.querySelector("a")

    expect(container.querySelector("b")).not.toBeNull()
    expect(link).not.toBeNull()
    expect(container.querySelector("code")).not.toBeNull()
    expect(link?.getAttribute("href")).toBe("https://example.com/x")
    expect(link?.className).toBe("c")
    expect(link?.getAttribute("title")).toBe("标题")
    expect(container.textContent).toBe("粗体 链接 代码")
  })

  it("does not let the model invent a link destination", () => {
    const protectedHtml = protectTranslationHtmlAttributes(
      createNodes("Click <b>here</b> now"),
      document,
    )

    const restored = restoreLikeProduction(
      protectedHtml,
      `点击 <a href="https://evil.example">这里</a> now`,
    )
    const container = render(restored)

    expect(container.querySelector("a[href]")).toBeNull()
    expect(container.textContent).toContain("这里")
  })

  it("strips every attribute from a model-created inline element and drops overlays", () => {
    const protectedHtml = protectTranslationHtmlAttributes(createNodes("<b>B</b>"), document)

    const restored = restoreLikeProduction(
      protectedHtml,
      `<b onclick="window.__s6=1" style="position:fixed;inset:0" class="overlay">译</b><img src=x onerror="window.__s6=1">`,
    )
    const container = render(restored)
    const bold = container.querySelector("b")

    expect(bold).not.toBeNull()
    expect(bold?.attributes.length).toBe(0)
    expect(container.querySelector("img")).toBeNull()
    expect(container.querySelector(".overlay")).toBeNull()
    expect(container.textContent).toBe("译")
    expect(restored.toLowerCase()).not.toContain("onclick")
    expect(injectedFlag("__s6")).toBeUndefined()
  })

  it("keeps KaTeX/MathML atoms and template contents through the marker restore", () => {
    const protectedHtml = protectTranslationHtmlAttributes(
      createNodes(
        `<span class="katex" data-rf-attr="0"><math><mi>x</mi><mo>=</mo><mn>1</mn></math></span> <template><span class="hidden-template-class" data-rf-attr="0">Hidden</span></template>`,
      ),
      document,
    )
    expect(protectedHtml.hasPlaceholders).toBe(true)

    const restored = restoreLikeProduction(
      protectedHtml,
      `<span data-rf-attr="0"><math><mi>x</mi><mo>=</mo><mn>1</mn></math></span> <template><span data-rf-attr="1">隐藏</span></template>`,
    )
    const container = render(restored)
    const atom = container.querySelector("span.katex")
    const template = container.querySelector("template")
    const templateSpan = template?.content.querySelector("span")

    expect(atom).not.toBeNull()
    expect(atom?.querySelector("math")).not.toBeNull()
    expect(atom?.querySelector("mi")?.textContent).toBe("x")
    expect(template).not.toBeNull()
    expect(templateSpan?.className).toBe("hidden-template-class")
    expect(templateSpan?.getAttribute("data-rf-attr")).toBe("0")
    expect(template?.content.textContent).toContain("隐藏")
    expect(container.textContent).toContain("x=1")
  })
})

describe("assertNoActiveContent", () => {
  it("accepts plain translated markup", () => {
    expect(assertNoActiveContent(`你好 <b>粗体</b> <a href="/x">链接</a>`, document)).toBe(true)
  })

  it.each([
    ["script element", `<script>window.__x=1</script>`],
    ["style element", `<style>body{display:none}</style>`],
    ["iframe", `<iframe srcdoc="<p>x</p>"></iframe>`],
    ["event handler attribute", `<b onclick="window.__x=1">x</b>`],
    ["javascript URL", `<a href="javascript:window.__x=1">x</a>`],
    ["whitespace-obfuscated javascript URL", `<a href="java\tscript:window.__x=1">x</a>`],
    ["data:text/html URL", `<a href="data:text/html,<script>x</script>">x</a>`],
  ])("rejects %s", (_, html) => {
    expect(assertNoActiveContent(html, document)).toBe(false)
  })
})

describe("assertNoActiveContent with trusted source attributes", () => {
  function trustedFrom(sourceHtml: string): ReadonlySet<string> {
    return buildSourceActiveAttributeTriples(sourceHtml, document)
  }

  /**
   * The render point's two branches (translation-modes.ts wrapper fallback):
   * trusted HTML is assigned as markup, anything else keeps only its words.
   */
  function renderLikeRenderPoint(html: string, trusted: ReadonlySet<string>): HTMLDivElement {
    const container = document.createElement("div")
    if (assertNoActiveContent(html, document, trusted)) {
      container.innerHTML = html
    } else {
      const template = document.createElement("template")
      template.innerHTML = html
      container.textContent = template.content.textContent ?? ""
    }
    return container
  }

  it("does not trust an active attribute the source run never had", () => {
    const trusted = trustedFrom(`你好 <b>bold</b> 世界`)
    expect(trusted.size).toBe(0)

    const answer = `你好 <b>粗体</b><img src=x onerror="window.__trusted=1"> 世界`
    expect(assertNoActiveContent(answer, document, trusted)).toBe(false)

    // Degraded to plain text: no element from the answer exists, so no event
    // handler was ever attached to the page.
    const container = renderLikeRenderPoint(answer, trusted)
    expect(container.children.length).toBe(0)
    expect(container.innerHTML.toLowerCase()).not.toContain("onerror")
    expect(container.textContent).toBe("你好 粗体 世界")
  })

  it("does not trust a source handler moved onto a different tag", () => {
    const trusted = trustedFrom(`<a onclick="go()">X</a>`)
    expect(trusted.has("a|onclick|go()")).toBe(true)

    expect(assertNoActiveContent(`<div onclick="go()">点击</div>`, document, trusted)).toBe(false)
  })

  it("does not trust a source script URL whose value the model changed", () => {
    const trusted = trustedFrom(`<a href="javascript:void(0)">X</a>`)
    expect(trusted.has("a|href|javascript:void(0)")).toBe(true)

    expect(assertNoActiveContent(`<a href="javascript:evil()">点击</a>`, document, trusted)).toBe(
      false,
    )
  })

  it("accepts an entity-encoded spelling of a source script URL (same value after parsing)", () => {
    const trusted = trustedFrom(`<a href="javascript:void(0)">X</a>`)
    expect(trusted.has("a|href|javascript:void(0)")).toBe(true)

    // The HTML parser decodes `&#106;` back to `j`, so the answer's attribute
    // value is byte-for-byte the source's. Triples must be built from parsed
    // values: comparing serialized spellings would reject a faithful answer.
    const answer = `<a href="&#106;avascript:void(0)">点击</a>`
    expect(assertNoActiveContent(answer, document, trusted)).toBe(true)

    const container = renderLikeRenderPoint(answer, trusted)
    expect(container.querySelector("a")?.getAttribute("href")).toBe("javascript:void(0)")
    expect(container.textContent).toBe("点击")
  })

  it("does not let an SVG xlink:href borrow trust from an HTML href triple", () => {
    const trusted = trustedFrom(`<a href="javascript:void(0)">X</a>`)
    expect(trusted.has("a|href|javascript:void(0)")).toBe(true)

    // `xlink:href` parses into the XLink namespace with localName `href`, but
    // it is a different attribute than HTML `href`: a source HTML href must
    // not authorize it, or namespace-hopping would launder a script URL.
    const answer = `<svg><a xlink:href="javascript:void(0)">点击</a></svg>`
    expect(assertNoActiveContent(answer, document, trusted)).toBe(false)

    const container = renderLikeRenderPoint(answer, trusted)
    expect(container.children.length).toBe(0)
    expect(container.textContent).toBe("点击")
  })

  it("does not treat a javascript: literal in a text attribute as a URL", () => {
    const html = `<b title="javascript:提示" aria-label="javascript:说明" value="javascript:x">译</b>`

    expect(assertNoActiveContent(html, document)).toBe(true)
    expect(assertNoActiveContent(html, document, trustedFrom(`<b>粗体</b>`))).toBe(true)
  })

  it("still rejects every active attribute when no trusted set is passed", () => {
    const html = `<a href="javascript:void(0)" onclick="go()">x</a>`

    expect(assertNoActiveContent(html, document)).toBe(false)
    expect(assertNoActiveContent(html, document, new Set())).toBe(false)
  })
})

describe("legacy positional binding identity check", () => {
  it("refuses to reattach source attributes when the answer's href disagrees with the source", () => {
    const protectedHtml = protectTranslationHtmlAttributes(
      createNodes(`<a href="/real">x</a>`),
      document,
    )

    // Control: an answer that keeps the source's own href is still bound by
    // position — the path is live, so the mismatch below is what blocks it.
    const faithful = render(protectedHtml.restoreLegacy(`<a href="/real">x</a>`))
    expect(faithful.querySelector("a")?.getAttribute("href")).toBe("/real")

    // Same tag sequence, different href: positional binding cannot be
    // trusted, so the source's href must not be pasted onto the answer.
    const restored = protectedHtml.restoreLegacy(`<a href="/other">x</a>`)
    const container = render(restored)

    expect(container.querySelector("a[href]")).toBeNull()
    expect(restored).not.toContain("/real")
    expect(restored.toLowerCase()).not.toContain("href")
    expect(container.textContent).toBe("x")
  })
})

describe("sanitizer empty-text guard", () => {
  it("falls back to escaped plain text when sanitizing erases every visible character", () => {
    const policy = {
      allowedTags: new Set(["b"]),
      allowedAttributes: new Set<string>(),
    }

    const sanitized = sanitizeTranslatedHtml(`<script>evil()</script>`, policy, document)

    // The script's words are kept as text; its element is not.
    expect(sanitized).toBe("evil()")
    const container = render(sanitized)
    expect(container.querySelector("script")).toBeNull()
    expect(container.textContent).toBe("evil()")
  })
})
