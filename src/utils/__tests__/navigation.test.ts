import { beforeEach, describe, expect, it, vi } from "vitest"
import { browser } from "#imports"
import {
  buildProviderConfigRoute,
  buildProviderTypeConfigRoute,
  buildTranslationSettingsRoute,
  getRequestedProviderId,
  getRequestedProviderType,
  getRequestedSection,
  openOptionsPage,
  providerRowAnchorId,
  shouldHighlightApiKey,
  TRANSLATION_SECTION_ID,
} from "../navigation"

describe("navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    browser.runtime.openOptionsPage = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    browser.tabs.create = vi.fn<(...args: any[]) => any>().mockResolvedValue({})
  })

  it("opens the options page as an extension tab", async () => {
    await openOptionsPage()

    expect(browser.tabs.create).toHaveBeenCalledWith({
      active: true,
      url: "chrome-extension://test-extension-id/options.html",
    })
    expect(browser.runtime.openOptionsPage).not.toHaveBeenCalled()
  })

  it("falls back to the runtime API when opening an extension tab fails", async () => {
    browser.tabs.create = vi.fn<(...args: any[]) => any>().mockRejectedValue(new Error("failed"))

    await openOptionsPage()

    expect(browser.runtime.openOptionsPage).toHaveBeenCalledOnce()
  })

  it("opens the options page with a hash route", async () => {
    await openOptionsPage({ route: "/api-providers?section=provider-config" })

    expect(browser.runtime.openOptionsPage).not.toHaveBeenCalled()
    expect(browser.tabs.create).toHaveBeenCalledWith({
      active: true,
      url: "chrome-extension://test-extension-id/options.html#/api-providers?section=provider-config",
    })
  })
})

describe("provider config routes", () => {
  it("addresses a provider by id", () => {
    expect(buildProviderConfigRoute("provider-1")).toBe(
      "/api-providers?section=provider-config&providerId=provider-1",
    )
  })

  it("addresses a provider by type", () => {
    expect(buildProviderTypeConfigRoute("openai-compatible")).toBe(
      "/api-providers?section=provider-config&providerType=openai-compatible",
    )
  })

  it("asks for the API key highlight only when requested", () => {
    expect(buildProviderTypeConfigRoute("openai-compatible", { highlightApiKey: true })).toBe(
      "/api-providers?section=provider-config&providerType=openai-compatible&highlight=apiKey",
    )
    expect(buildProviderConfigRoute("provider-1", { highlightApiKey: false })).not.toContain(
      "highlight",
    )
  })

  it("reads back what it wrote", () => {
    const search = new URL(
      `https://x${buildProviderTypeConfigRoute("openai-compatible", { highlightApiKey: true })}`,
    ).search

    expect(getRequestedProviderType(search)).toBe("openai-compatible")
    expect(shouldHighlightApiKey(search)).toBe(true)
  })

  it("reads the provider id back from the same route", () => {
    const search = new URL(
      `https://x${buildProviderConfigRoute("provider-1", { highlightApiKey: true })}`,
    ).search

    expect(getRequestedProviderId(search)).toBe("provider-1")
    expect(shouldHighlightApiKey(search)).toBe(true)
    expect(getRequestedProviderId("?providerId=%20%20")).toBeNull()
  })

  it("gives a provider row an id no other provider shares", () => {
    expect(providerRowAnchorId("provider-1")).toBe("provider-provider-1")
  })

  it("treats a blank or absent provider type as no request", () => {
    expect(getRequestedProviderType("?providerType=%20%20")).toBeNull()
    expect(getRequestedProviderType("?section=provider-config")).toBeNull()
  })

  it("highlights nothing for an unknown highlight target", () => {
    expect(shouldHighlightApiKey("?highlight=password")).toBe(false)
    expect(shouldHighlightApiKey("")).toBe(false)
  })
})

describe("settings section routes", () => {
  it("addresses the section the settings page actually renders", () => {
    const route = buildTranslationSettingsRoute()

    expect(route).toBe("/?section=translation")
    // The same id the settings page gives that section: the page reads its own
    // layout, so a route that names anything else lands nowhere.
    expect(route).toContain(`section=${TRANSLATION_SECTION_ID}`)
  })

  it("reads back the section it wrote", () => {
    const search = new URL(`https://x${buildTranslationSettingsRoute()}`).search

    expect(getRequestedSection(search)).toBe(TRANSLATION_SECTION_ID)
  })

  it("treats a blank or absent section as no request", () => {
    expect(getRequestedSection("?section=%20%20")).toBeNull()
    expect(getRequestedSection("?provider=provider-1")).toBeNull()
    expect(getRequestedSection("")).toBeNull()
  })
})
