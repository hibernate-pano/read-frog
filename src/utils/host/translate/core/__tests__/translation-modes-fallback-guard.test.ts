// @vitest-environment jsdom
// The translationOnly wrapper fallback re-checks the HTML it is about to put
// into innerHTML: restore() already sanitized, but if active content is still
// present the answer must be rendered as plain text with its words kept.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { CONTENT_WRAPPER_CLASS } from "@/utils/constants/dom-labels"
import { flushBatchedOperations } from "../../../dom/batch-dom"
import { removeAllTranslatedWrapperNodes } from "../../dom/translation-cleanup"
import { translateNodeTranslationOnlyMode } from "../translation-modes"

const { mockShouldFilterSmallParagraph, mockTranslateTextForPage, mockShouldSkipAsTargetLanguage } =
  vi.hoisted(() => ({
    mockShouldFilterSmallParagraph: vi.fn<(...args: any[]) => any>(),
    mockTranslateTextForPage: vi.fn<(...args: any[]) => any>(),
    mockShouldSkipAsTargetLanguage: vi.fn<(...args: any[]) => any>(),
  }))

vi.mock("@/utils/host/translate/filter-small-paragraph", () => ({
  shouldFilterSmallParagraph: mockShouldFilterSmallParagraph,
}))

vi.mock("@/utils/host/translate/translate-variants", () => ({
  translateTextForPage: mockTranslateTextForPage,
}))

vi.mock("@/utils/host/translate/target-language-skip", () => ({
  shouldSkipAsTargetLanguage: mockShouldSkipAsTargetLanguage,
}))

describe("translationOnly wrapper fallback active-content guard", () => {
  beforeEach(() => {
    document.body.replaceChildren()
    mockShouldFilterSmallParagraph.mockReset().mockResolvedValue(false)
    mockShouldSkipAsTargetLanguage.mockReset().mockResolvedValue(false)
    mockTranslateTextForPage.mockReset()
  })

  afterEach(() => {
    removeAllTranslatedWrapperNodes(document)
  })

  it("renders the answer as plain text when the restore output still carries active content", async () => {
    const p = document.createElement("p")
    const button = document.createElement("button")
    button.textContent = "Buy now"
    p.append(button, document.createTextNode(" and more text"))
    document.body.append(p)

    // The source owns the <button>, so the source-derived allowlist lets the
    // provider's <button> through restore. The extra <i> breaks in-place
    // alignment, so the run lands in the wrapper fallback with that button
    // still in the answer — exactly what the render-point guard must catch.
    mockTranslateTextForPage.mockResolvedValue(`<button>购买</button> <i>以及更多</i>`)

    await translateNodeTranslationOnlyMode([p], "walk-1", DEFAULT_CONFIG)
    flushBatchedOperations()

    const wrapper = p.querySelector<HTMLElement>(`.${CONTENT_WRAPPER_CLASS}`)
    expect(wrapper).not.toBeNull()

    // Words kept, markup dropped: the fallback assigned textContent, never
    // innerHTML, so no element from the answer exists in the wrapper.
    expect(p.textContent).toBe("购买 以及更多")
    expect(wrapper!.children.length).toBe(0)
    expect(wrapper!.innerHTML).toBe("购买 以及更多")
    expect(wrapper!.querySelector("button, i")).toBeNull()
  })

  it("keeps a source page's own onclick and javascript: href through the wrapper fallback", async () => {
    const p = document.createElement("p")
    p.innerHTML = `<a href="javascript:void(0)" onclick="go()">X</a> <b class="k">Y</b>`
    document.body.append(p)

    // Markers survive, but the extra <i> breaks in-place alignment so the run
    // lands in the wrapper fallback carrying the source-reattached attributes.
    mockTranslateTextForPage.mockResolvedValue(
      `<a data-rf-attr="0">点击</a> <b data-rf-attr="1">呀</b> <i>额外</i>`,
    )

    await translateNodeTranslationOnlyMode([p], "walk-1", DEFAULT_CONFIG)
    flushBatchedOperations()

    const wrapper = p.querySelector<HTMLElement>(`.${CONTENT_WRAPPER_CLASS}`)
    expect(wrapper).not.toBeNull()

    // Source attributes are the page's own behavior: they are trusted by exact
    // triple, so the answer renders as HTML instead of degrading to text.
    const link = wrapper!.querySelector("a")
    expect(link).not.toBeNull()
    expect(link!.getAttribute("href")).toBe("javascript:void(0)")
    expect(link!.getAttribute("onclick")).toBe("go()")
    expect(wrapper!.querySelector("b.k")).not.toBeNull()
    expect(wrapper!.querySelector("i")).not.toBeNull()
    expect(wrapper!.textContent).toBe("点击 呀 额外")
  })

  it("does not degrade on a translated text attribute that merely contains javascript:", async () => {
    const p = document.createElement("p")
    p.innerHTML = `<a href="javascript:void(0)" onclick="go()" title="提示">X</a> 及 <b>Y</b>`
    document.body.append(p)

    // The model translated `title` into prose that happens to contain the
    // literal `javascript:`. `title` is not a URL attribute, so it is never
    // scanned; the source's own href/onclick are trusted triples. The extra
    // <i> forces the answer into the wrapper fallback where the guard decides.
    mockTranslateTextForPage.mockResolvedValue(
      `<a data-rf-attr="0" title="javascript:提示">点击</a> 及 <b>呀</b> <i>额外</i>`,
    )

    await translateNodeTranslationOnlyMode([p], "walk-1", DEFAULT_CONFIG)
    flushBatchedOperations()

    const wrapper = p.querySelector<HTMLElement>(`.${CONTENT_WRAPPER_CLASS}`)
    expect(wrapper).not.toBeNull()

    const link = wrapper!.querySelector("a")
    expect(link).not.toBeNull()
    expect(link!.getAttribute("title")).toBe("javascript:提示")
    expect(link!.getAttribute("onclick")).toBe("go()")
    expect(wrapper!.querySelector("i")).not.toBeNull()
  })
})
