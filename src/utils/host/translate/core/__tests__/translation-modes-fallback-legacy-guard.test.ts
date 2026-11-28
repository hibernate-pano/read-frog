// @vitest-environment jsdom
// The legacy positional-binding path reattaches source attributes onto the
// answer when the marker protocol was lost. Those source attributes must still
// render at the wrapper fallback — they are the page's own behavior, trusted by
// exact tag/name/value triple, not the provider's.
//
// Kept in its own file: a marker-integrity failure marks the provider as
// legacy-only for the rest of the module session, and module state is isolated
// per test file. Sharing a file with the marker-path tests would flip them to
// the legacy path mid-run.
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

describe("translationOnly wrapper fallback guard on the legacy path", () => {
  beforeEach(() => {
    document.body.replaceChildren()
    mockShouldFilterSmallParagraph.mockReset().mockResolvedValue(false)
    mockShouldSkipAsTargetLanguage.mockReset().mockResolvedValue(false)
    mockTranslateTextForPage.mockReset()
  })

  afterEach(() => {
    removeAllTranslatedWrapperNodes(document)
  })

  it("keeps source attributes through the legacy positional-binding path", async () => {
    const p = document.createElement("p")
    p.innerHTML = `<a href="javascript:void(0)" onclick="go()">X</a> <b class="k">Y</b>`
    document.body.append(p)

    // The first answer loses the markers, so the request falls back to the
    // legacy path. The retry echoes the source href (positional binding is
    // allowed) but leaves the <b> empty, so in-place alignment cannot cover the
    // run and the wrapper fallback decides what to render.
    mockTranslateTextForPage
      .mockResolvedValueOnce(`<a>点击</a> <b>呀</b>`)
      .mockResolvedValueOnce(`<a href="javascript:void(0)">点击</a> <b class="k"></b>`)

    await translateNodeTranslationOnlyMode([p], "walk-1", DEFAULT_CONFIG)
    flushBatchedOperations()

    const wrapper = p.querySelector<HTMLElement>(`.${CONTENT_WRAPPER_CLASS}`)
    expect(wrapper).not.toBeNull()

    const link = wrapper!.querySelector("a")
    expect(link).not.toBeNull()
    expect(link!.getAttribute("href")).toBe("javascript:void(0)")
    expect(link!.getAttribute("onclick")).toBe("go()")
    expect(wrapper!.querySelector("b.k")).not.toBeNull()
  })
})
