// @vitest-environment jsdom
// S1 — a provider that breaks the HTML attribute-marker protocol must fall
// back to the legacy path without surfacing an error, and the legacy path
// must sanitize what it renders. The second request through the same provider
// stays on the legacy path (the DeepLX probe) and must be clean too.
import type { TransNode } from "@/types/dom"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { createPageTranslationRequest, preparePageTranslationSource } from "../translation-request"

const { mockTranslateTextForPage } = vi.hoisted(() => ({
  mockTranslateTextForPage: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/host/translate/translate-variants", () => ({
  translateTextForPage: mockTranslateTextForPage,
}))

const MALICIOUS_ANSWER = `<img src=x onerror="window.__s7=1"><a href="javascript:window.__s7=1">x</a>`

function createNodes(html: string): TransNode[] {
  const container = document.createElement("div")
  container.innerHTML = html
  return Array.from(container.childNodes).filter(
    (node): node is TransNode => node.nodeType === Node.TEXT_NODE || node instanceof HTMLElement,
  )
}

function expectCleanAnswer(html: string): void {
  expect(html).toContain("x")
  expect(html.toLowerCase()).not.toContain("<img")
  expect(html.toLowerCase()).not.toContain("onerror")
  expect(html.toLowerCase()).not.toContain("javascript:")
  expect(html.toLowerCase()).not.toContain("<a")
  expect((window as unknown as Record<string, unknown>).__s7).toBeUndefined()
}

describe("S1 marker-protocol failure falls back to a sanitized legacy answer", () => {
  beforeEach(() => {
    mockTranslateTextForPage.mockReset()
  })

  it("keeps going after dropped markers and stays on the legacy path for the same provider", async () => {
    const source = preparePageTranslationSource(
      createNodes(`Click <b class="action">here</b> now`),
      DEFAULT_CONFIG,
    )
    expect(source).not.toBeNull()

    const request = createPageTranslationRequest(source!, DEFAULT_CONFIG, "html", {
      preserveLineBreaks: false,
      forceRetranslation: false,
    })

    mockTranslateTextForPage.mockResolvedValue(MALICIOUS_ANSWER)

    // First answer drops the marker: restore throws internally, the marker
    // path is retired for this provider, and the legacy answer is rendered.
    const first = await request.translate()

    // Second request goes straight to legacy: no marker-bearing request HTML.
    const second = await request.translate()

    expectCleanAnswer(first)
    expectCleanAnswer(second)

    const requestedTexts = mockTranslateTextForPage.mock.calls.map((call) => String(call[0]))
    expect(requestedTexts.length).toBe(3)
    expect(requestedTexts[0]).toContain("data-rf-attr")
    expect(requestedTexts[1]).not.toContain("data-rf-attr")
    expect(requestedTexts[2]).not.toContain("data-rf-attr")
  })
})
