import type * as RegistryModule from "../translation-residual-registry"
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"

const LONG_A = "这是一条长度足够的译文串，用于验证还原。"
const LONG_B = "另一条长度足够的译文串，用于验证计数。"
const SHORT = "短译文"

// The registry is a module-level singleton (one per frame on purpose), so each
// test gets a fresh copy instead of sharing state with its neighbours.
async function freshRegistry(): Promise<typeof RegistryModule> {
  vi.resetModules()
  return import("../translation-residual-registry")
}

function writeTextNode(value: string): Text {
  const node = document.createTextNode(value)
  document.body.append(node)
  return node
}

function writeElement(html: string): HTMLElement {
  const element = document.createElement("div")
  element.innerHTML = html
  document.body.append(element)
  return element
}

beforeEach(() => {
  document.body.replaceChildren()
})

describe("translation residual registry", () => {
  it("restores an exact whole-string copy and counts it as restored", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(LONG_A, "Original text", "run-1")
    const node = writeTextNode(LONG_A)

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 1, unresolved: 0 })
    expect(node.data).toBe("Original text")
  })

  it("restores every copy of a string registered twice with the same original", async () => {
    const registry = await freshRegistry()
    const first = writeTextNode(LONG_A)
    registry.registerResidualText(LONG_A, "Original one", "run-1")
    first.data = LONG_A
    const second = writeTextNode(LONG_A)
    registry.registerResidualText(LONG_A, "Original one", "run-2")
    second.data = LONG_A

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 2, unresolved: 0 })
    expect([first.data, second.data]).toEqual(["Original one", "Original one"])
  })

  it("skips and reports two different originals under one translated string", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(LONG_A, "Original one", "run-1")
    registry.registerResidualText(LONG_A, "Original two", "run-2")
    const first = writeTextNode(LONG_A)
    const second = writeTextNode(LONG_A)
    first.data = LONG_A
    second.data = LONG_A

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 0, unresolved: 1 })
    // Neither copy may be rewritten: the right original is unknown.
    expect([first.data, second.data]).toEqual([LONG_A, LONG_A])
  })

  it("skips and reports a copy count that does not match what we wrote", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(LONG_A, "Original text", "run-1")
    const node = writeTextNode(LONG_A)
    // A second, site-owned copy of the same string: ambiguous, so no write.
    writeTextNode(LONG_A)

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 0, unresolved: 1 })
    expect(node.data).toBe(LONG_A)
  })

  it("never restores a translation shorter than the floor, but reports it", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(SHORT, "Original short", "run-1")
    const node = writeTextNode(SHORT)

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 0, unresolved: 1 })
    expect(node.data).toBe(SHORT)
  })

  it("does not register a blanked fragment", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText("", "Original text", "run-1")
    writeTextNode("")

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 0, unresolved: 0 })
  })

  it("ignores a string that is no longer on the page", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(LONG_A, "Original text", "run-1")

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 0, unresolved: 0 })
  })

  it("drops a run's entries when its translation is replaced", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(LONG_A, "Original text", "run-1")
    registry.dropResidualsForRun("run-1")
    writeTextNode(LONG_A)

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 0, unresolved: 0 })
  })

  it("releases a copy the regular restore path already unwound", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(LONG_A, "Original text", "run-1")
    // The record path wrote the original back; a stray copy of the string is
    // the site's own text and must not be rewritten.
    registry.releaseResidualCopy("run-1", LONG_A)
    const siteCopy = writeTextNode(LONG_A)

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 0, unresolved: 0 })
    expect(siteCopy.data).toBe(LONG_A)
  })

  it("restores attributes and removes one that was absent", async () => {
    const registry = await freshRegistry()
    registry.registerResidualAttribute("title", LONG_A, "Original title", "run-1")
    registry.registerResidualAttribute("alt", LONG_B, "", "run-1")
    const host = writeElement(`<p id="t" title="${LONG_A}">x</p><img id="a" alt="${LONG_B}">`)
    const titleElement = host.querySelector("#t")!
    const altElement = host.querySelector("#a")!

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 2, unresolved: 0 })
    expect(titleElement.getAttribute("title")).toBe("Original title")
    expect(altElement.hasAttribute("alt")).toBe(false)
  })

  it("does not touch an attribute the site changed meanwhile", async () => {
    const registry = await freshRegistry()
    registry.registerResidualAttribute("title", LONG_A, "Original title", "run-1")
    const host = writeElement(`<p id="t" title="site-owned value">x</p>`)

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 0, unresolved: 0 })
    expect(host.querySelector("#t")!.getAttribute("title")).toBe("site-owned value")
  })

  it("reaches text inside an open shadow root", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(LONG_A, "Original text", "run-1")
    const host = document.createElement("div")
    document.body.append(host)
    const shadow = host.attachShadow({ mode: "open" })
    const node = document.createTextNode(LONG_A)
    shadow.append(node)

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 1, unresolved: 0 })
    expect(node.data).toBe("Original text")
  })

  it("clears entries on a route change", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(LONG_A, "Original text", "run-1")
    registry.clearResidualRegistry()
    const node = writeTextNode(LONG_A)

    expect(registry.consumeResidualRegistry()).toEqual({ restored: 0, unresolved: 0 })
    expect(node.data).toBe(LONG_A)
  })

  it("claims the residual toast once per page", async () => {
    const registry = await freshRegistry()
    expect(registry.claimResidualToast()).toBe(true)
    expect(registry.claimResidualToast()).toBe(false)
    // A route change clears the entries but not the fact the user was told.
    registry.clearResidualRegistry()
    expect(registry.claimResidualToast()).toBe(false)
  })

  it("consumes the registry exactly once", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(LONG_A, "Original text", "run-1")
    const node = writeTextNode(LONG_A)
    expect(registry.consumeResidualRegistry()).toEqual({ restored: 1, unresolved: 0 })
    expect(node.data).toBe("Original text")
    node.data = LONG_A
    expect(registry.consumeResidualRegistry()).toEqual({ restored: 0, unresolved: 0 })
  })

  it("survives a null document.body instead of throwing", async () => {
    const registry = await freshRegistry()
    const original = Object.getOwnPropertyDescriptor(Document.prototype, "body")
    Object.defineProperty(document, "body", { value: null, configurable: true })
    try {
      // Registering counts page copies, and consuming scans the page: both must
      // return quietly rather than throw on a page that has no body yet.
      expect(() => registry.registerResidualText(LONG_A, "Original text", "run-1")).not.toThrow()
      expect(registry.consumeResidualRegistry()).toEqual({ restored: 0, unresolved: 0 })
    } finally {
      if (original) Object.defineProperty(document, "body", original)
      else delete (document as unknown as Record<string, unknown>).body
    }
  })

  it("reports an evicted string that a route change left on the page", async () => {
    const registry = await freshRegistry()
    // Fill past the LRU cap so the first entry is evicted, then keep its text on
    // the page: the mapping is gone, but the string is still ours and visible.
    const evictedText = "被挤出的译文串，长度足够，用于验证路由切换后仍然上报。"
    registry.registerResidualText(evictedText, "Evicted original", "run-evict")
    const evictedNode = writeTextNode(evictedText)
    for (let i = 0; i < 2001; i += 1) {
      registry.registerResidualText(
        `填充译文串编号 ${i}，长度足够用于淘汰。`,
        `filler ${i}`,
        `run-fill-${i}`,
      )
    }

    registry.clearResidualRegistry()
    // Nothing is restorable after the route change, but the frozen string must
    // still be reported: a clean-looking shutdown here would be the original
    // bug in a new coat.
    expect(evictedNode.data).toBe(evictedText)
    const result = registry.consumeResidualRegistry()
    expect(result.restored).toBe(0)
    expect(result.unresolved).toBeGreaterThan(0)
  })

  it("scans the page once per route change, not once per entry", async () => {
    const registry = await freshRegistry()
    // Enough entries that a per-entry rescan would be unmistakable, plus one
    // string the page still shows so the scan actually has work to do.
    const shown = "路由切换后仍留在页面上的译文串，长度足够。"
    registry.registerResidualText(shown, "Shown original", "run-shown")
    writeTextNode(shown)
    for (let i = 0; i < 2000; i += 1) {
      registry.registerResidualText(
        `批量译文串 ${i}，长度足够用于计数。`,
        `bulk ${i}`,
        `run-bulk-${i}`,
      )
    }

    // A page walk is exactly one TreeWalker per scope; counting them measures
    // how many times the page is read, which is what must stay constant.
    const visitSpy = vi.spyOn(Document.prototype, "createTreeWalker")
    try {
      registry.clearResidualRegistry()
      // snapshotPage calls deepQueryAllSelector once; visitPage adds one more
      // per open shadow root. A per-entry rescan would be ~2000 calls.
      expect(visitSpy.mock.calls.length).toBeGreaterThan(0)
      expect(visitSpy.mock.calls.length).toBeLessThan(5)
    } finally {
      visitSpy.mockRestore()
    }
    expect(registry.consumeResidualRegistry().unresolved).toBeGreaterThan(0)
  })

  it("recognises text we wrote as its own, including a short translation", async () => {
    const registry = await freshRegistry()
    // Below the 12-code-point restore floor: unusable for a restore, still ours.
    registry.registerResidualText(SHORT, "Original", "run-1")

    expect(registry.isOwnWrittenText(SHORT)).toBe(true)
    expect(registry.isOwnWrittenText("some other page text")).toBe(false)
  })

  it("compares through the shared text preparation on both sides", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(LONG_A, "Original", "run-1")

    // Same invisible characters and surrounding whitespace the page text may
    // carry after a serialize round-trip.
    expect(registry.isOwnWrittenText(`\u200B${LONG_A}\uFEFF `)).toBe(true)
  })

  it("recognises an attribute value we wrote", async () => {
    const registry = await freshRegistry()
    registry.registerResidualAttribute("title", LONG_B, "", "run-1")

    expect(registry.isOwnWrittenText(LONG_B)).toBe(true)
  })

  it("keeps recognising a string the LRU cap evicted", async () => {
    const registry = await freshRegistry()
    for (let i = 0; i <= registry.RESIDUAL_MAX_ENTRIES; i += 1) {
      registry.registerResidualText(`译文串 ${i}，长度足够`, "Original", "run-1")
    }

    expect(registry.isOwnWrittenText("译文串 0，长度足够")).toBe(true)
  })

  it("forgets its own strings on a clear and on a consume", async () => {
    const registry = await freshRegistry()
    registry.registerResidualText(LONG_A, "Original", "run-1")
    expect(registry.isOwnWrittenText(LONG_A)).toBe(true)
    registry.clearResidualRegistry()
    expect(registry.isOwnWrittenText(LONG_A)).toBe(false)

    registry.registerResidualText(LONG_B, "Original", "run-2")
    expect(registry.isOwnWrittenText(LONG_B)).toBe(true)
    registry.consumeResidualRegistry()
    expect(registry.isOwnWrittenText(LONG_B)).toBe(false)
  })
})
