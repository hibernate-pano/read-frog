// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"
import { isMacPlatform } from "../os"

const originalNavigator = {
  platform: navigator.platform,
  userAgent: navigator.userAgent,
}

/**
 * The three signals detectOS falls back through, set independently so each
 * test pins which one it expects the answer to come from.
 */
function setNavigatorSignals({
  userAgentData,
  platform,
  userAgent,
}: {
  userAgentData?: { platform?: string }
  platform: string
  userAgent: string
}) {
  if (userAgentData) {
    Object.defineProperty(navigator, "userAgentData", {
      configurable: true,
      value: userAgentData,
    })
  } else {
    Reflect.deleteProperty(navigator, "userAgentData")
  }
  Object.defineProperty(navigator, "platform", { configurable: true, value: platform })
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: userAgent })
}

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, "userAgentData")
  Object.defineProperty(navigator, "platform", {
    configurable: true,
    value: originalNavigator.platform,
  })
  Object.defineProperty(navigator, "userAgent", {
    configurable: true,
    value: originalNavigator.userAgent,
  })
})

describe("isMacPlatform", () => {
  it("trusts userAgentData.platform over the other signals", () => {
    setNavigatorSignals({
      userAgentData: { platform: "macOS" },
      platform: "Win32",
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    })

    expect(isMacPlatform()).toBe(true)
  })

  it("does not let a Mac user agent override userAgentData reporting Windows", () => {
    setNavigatorSignals({
      userAgentData: { platform: "Windows" },
      platform: "MacIntel",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    })

    expect(isMacPlatform()).toBe(false)
  })

  it("falls back to navigator.platform when userAgentData is missing", () => {
    setNavigatorSignals({
      platform: "MacIntel",
      // UA-CH strips the "Mac" wording from the UA string in this case.
      userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
    })

    expect(isMacPlatform()).toBe(true)
  })

  it("falls back to the user agent when platform is empty", () => {
    setNavigatorSignals({
      platform: "",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    })

    expect(isMacPlatform()).toBe(true)
  })

  it("returns false on Windows", () => {
    setNavigatorSignals({
      userAgentData: { platform: "Windows" },
      platform: "Win32",
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    })

    expect(isMacPlatform()).toBe(false)
  })

  it("returns false without a navigator instead of throwing", () => {
    vi.stubGlobal("navigator", undefined)

    expect(isMacPlatform()).toBe(false)
  })
})
