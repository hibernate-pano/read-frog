// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"
import {
  formatHotkey,
  formatHotkeyParts,
  getCommandPaletteShortcutHint,
  isMacPlatform,
} from "../os"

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

type NavigatorSignals = Parameters<typeof setNavigatorSignals>[0]

// Path A: navigator.userAgentData exists. The other signals deliberately
// disagree, so a test only passes if userAgentData is what decide the platform.
const MACOS_USER_AGENT_DATA: NavigatorSignals = {
  userAgentData: { platform: "macOS" },
  platform: "Win32",
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
}
const WINDOWS_USER_AGENT_DATA: NavigatorSignals = {
  userAgentData: { platform: "Windows" },
  platform: "MacIntel",
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
}

// Path B: no userAgentData, so navigator.platform must decide.
const MACOS_PLATFORM_ONLY: NavigatorSignals = {
  platform: "MacIntel",
  // UA-CH strips the "Mac" wording from the UA string in this case.
  userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
}
const WINDOWS_PLATFORM_ONLY: NavigatorSignals = {
  platform: "Win32",
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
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

describe("formatHotkey", () => {
  it("renders macOS symbols from userAgentData.platform", () => {
    setNavigatorSignals(MACOS_USER_AGENT_DATA)

    expect(formatHotkey("Mod+Shift+H")).toBe("⇧ ⌘ H")
  })

  it("renders Windows labels from userAgentData.platform", () => {
    setNavigatorSignals(WINDOWS_USER_AGENT_DATA)

    expect(formatHotkey("Mod+Shift+H")).toBe("Ctrl+Shift+H")
  })

  it("renders macOS symbols from navigator.platform when userAgentData is missing", () => {
    setNavigatorSignals(MACOS_PLATFORM_ONLY)

    expect(formatHotkey("Mod+Shift+H")).toBe("⇧ ⌘ H")
  })

  it("renders Windows labels from navigator.platform when userAgentData is missing", () => {
    setNavigatorSignals(WINDOWS_PLATFORM_ONLY)

    expect(formatHotkey("Mod+Shift+H")).toBe("Ctrl+Shift+H")
  })
})

describe("formatHotkeyParts", () => {
  it("renders macOS symbol parts from userAgentData.platform", () => {
    setNavigatorSignals(MACOS_USER_AGENT_DATA)

    expect(formatHotkeyParts("Mod+Shift+H")).toEqual(["⇧", "⌘", "H"])
  })

  it("renders Windows label parts from userAgentData.platform", () => {
    setNavigatorSignals(WINDOWS_USER_AGENT_DATA)

    expect(formatHotkeyParts("Mod+Shift+H")).toEqual(["Ctrl", "Shift", "H"])
  })

  it("renders macOS symbol parts from navigator.platform when userAgentData is missing", () => {
    setNavigatorSignals(MACOS_PLATFORM_ONLY)

    expect(formatHotkeyParts("Mod+Shift+H")).toEqual(["⇧", "⌘", "H"])
  })

  it("renders Windows label parts from navigator.platform when userAgentData is missing", () => {
    setNavigatorSignals(WINDOWS_PLATFORM_ONLY)

    expect(formatHotkeyParts("Mod+Shift+H")).toEqual(["Ctrl", "Shift", "H"])
  })
})

describe("getCommandPaletteShortcutHint", () => {
  it("returns the Command hint from userAgentData.platform", () => {
    setNavigatorSignals(MACOS_USER_AGENT_DATA)

    expect(getCommandPaletteShortcutHint()).toBe("⌘K")
  })

  it("returns the Control hint from userAgentData.platform", () => {
    setNavigatorSignals(WINDOWS_USER_AGENT_DATA)

    expect(getCommandPaletteShortcutHint()).toBe("Ctrl+K")
  })

  it("returns the Command hint from navigator.platform when userAgentData is missing", () => {
    setNavigatorSignals(MACOS_PLATFORM_ONLY)

    expect(getCommandPaletteShortcutHint()).toBe("⌘K")
  })

  it("returns the Control hint from navigator.platform when userAgentData is missing", () => {
    setNavigatorSignals(WINDOWS_PLATFORM_ONLY)

    expect(getCommandPaletteShortcutHint()).toBe("Ctrl+K")
  })

  // This pins the classification (iOS is not macOS), not device behavior: iOS
  // runs no extension, so the branch is unreachable in practice.
  it("treats iOS as non-Mac, matching the hotkey formatter", () => {
    // Real iOS browsers expose no userAgentData, so the reachable path is
    // navigator.platform. It must be a literal iPhone string: detectOS checks
    // /Mac/ before /iPhone|iPad|iPod/, and any iOS user agent contains
    // "like Mac OS X", so omitting platform would classify the device as MacOS.
    setNavigatorSignals({
      platform: "iPhone",
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    })

    expect(
      getCommandPaletteShortcutHint(),
      "若此条失败：iOS 的归类口径被改回 Mac（⌘K）。裁定是 iOS 归非 Mac（Ctrl），且只有 platform 字面 iPhone 这条路径可达。",
    ).toBe("Ctrl+K")
    expect(formatHotkey("Mod+K")).toBe("Ctrl+K")
    expect(formatHotkeyParts("Mod+K")).toEqual(["Ctrl", "K"])
  })

  // Pins detectOS precedence, not ideal behavior: iPadOS 13+ reports platform
  // "MacIntel" for desktop-site compatibility, and a UA-only input contains
  // "like Mac OS X". Both hit /Mac/ before /iPhone|iPad/, so they classify as
  // macOS. Revisit only if IOS_PATTERN moves ahead of MACOS_PATTERN.
  it("classifies an iPad user agent as macOS, because /Mac/ is tested first", () => {
    setNavigatorSignals({
      platform: "MacIntel",
      userAgent: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
    })

    expect(
      getCommandPaletteShortcutHint(),
      "若此条失败：有人把 IOS_PATTERN 挪到了 MACOS_PATTERN 之前。那是对 iPad 的用户可见改动（⌘K → Ctrl+K），须先有明确裁定；不要直接把断言改绿。",
    ).toBe("⌘K")
  })
})

// The platform check feeds every shortcut label, so the two detection paths
// must not drift apart: the same input has to render identically either way.
describe("platform detection paths agree", () => {
  const platforms = [
    {
      name: "macOS",
      withUserAgentData: MACOS_USER_AGENT_DATA,
      withoutUserAgentData: MACOS_PLATFORM_ONLY,
      expectedHint: "⌘K",
    },
    {
      name: "Windows",
      withUserAgentData: WINDOWS_USER_AGENT_DATA,
      withoutUserAgentData: WINDOWS_PLATFORM_ONLY,
      expectedHint: "Ctrl+K",
    },
  ]

  for (const platform of platforms) {
    it(`renders ${platform.name} shortcuts identically with and without userAgentData`, () => {
      setNavigatorSignals(platform.withUserAgentData)
      const fromUserAgentData = {
        hotkey: formatHotkey("Mod+Shift+H"),
        parts: formatHotkeyParts("Mod+Shift+H"),
        hint: getCommandPaletteShortcutHint(),
      }

      setNavigatorSignals(platform.withoutUserAgentData)
      const fromPlatform = {
        hotkey: formatHotkey("Mod+Shift+H"),
        parts: formatHotkeyParts("Mod+Shift+H"),
        hint: getCommandPaletteShortcutHint(),
      }

      expect(fromPlatform).toEqual(fromUserAgentData)
      expect(fromUserAgentData.hint).toBe(platform.expectedHint)
    })
  }
})
