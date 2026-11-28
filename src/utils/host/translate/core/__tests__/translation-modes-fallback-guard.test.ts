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
})
