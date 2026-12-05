// @vitest-environment jsdom

import type { ReactNode } from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { TextInput } from "@/entrypoints/translation-hub/components/text-input"

const {
  inputTextAtom,
  sourceLangCodeAtom,
  targetLangCodeAtom,
  translateRequestAtom,
  translationHubAtom,
  pageTranslationAtom,
  providersAtom,
} = vi.hoisted(() => ({
  inputTextAtom: {},
  sourceLangCodeAtom: {},
  targetLangCodeAtom: {},
  translateRequestAtom: {},
  translationHubAtom: {},
  pageTranslationAtom: {},
  providersAtom: {},
}))

vi.mock("jotai", () => ({
  useAtom: () => ["", vi.fn<(value: unknown) => void>()],
  useAtomValue: (atom: object) => {
    if (atom === translationHubAtom) return { promptId: null }
    if (atom === pageTranslationAtom) {
      return { customPromptsConfig: { promptId: "default", patterns: [] } }
    }
    if (atom === providersAtom) return [{ id: "provider-1", enabled: true }]
    return undefined
  },
  useSetAtom: () => vi.fn<(value: unknown) => void>(),
}))

vi.mock("@/utils/atoms/config", () => ({
  configFieldsAtomMap: {
    translationHub: translationHubAtom,
    pageTranslation: pageTranslationAtom,
    providersConfig: providersAtom,
  },
}))

vi.mock("@/utils/i18n", () => ({ i18n: { t: (key: string) => key } }))

vi.mock("@/entrypoints/translation-hub/atoms", () => ({
  inputTextAtom,
  sourceLangCodeAtom,
  targetLangCodeAtom,
  translateRequestAtom,
}))

vi.mock("@/entrypoints/translation-hub/prompt", () => ({
  getHubPromptConfig: () => ({ promptId: "default", patterns: [] }),
}))

vi.mock("@/components/ui/base-ui/button", () => ({
  Button: ({ children }: { children: ReactNode }) => <button type="button">{children}</button>,
}))

vi.mock("@/components/ui/base-ui/textarea", () => ({
  Textarea: () => <textarea aria-label="hub input" />,
}))

const originalNavigator = {
  platform: navigator.platform,
  userAgent: navigator.userAgent,
}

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
  cleanup()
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

describe("TextInput shortcut hint", () => {
  it("shows ⌘↵ when userAgentData reports macOS", () => {
    setNavigatorSignals({
      userAgentData: { platform: "macOS" },
      platform: "Win32",
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    })

    render(<TextInput />)

    expect(screen.getByText("⌘↵")).toBeInTheDocument()
    expect(screen.queryByText("Ctrl+Enter")).toBeNull()
  })

  it("shows ⌘↵ when only navigator.platform identifies a Mac", () => {
    setNavigatorSignals({
      platform: "MacIntel",
      userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
    })

    render(<TextInput />)

    expect(screen.getByText("⌘↵")).toBeInTheDocument()
    expect(screen.queryByText("Ctrl+Enter")).toBeNull()
  })

  it("shows Ctrl+Enter on Windows", () => {
    setNavigatorSignals({
      userAgentData: { platform: "Windows" },
      platform: "Win32",
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    })

    render(<TextInput />)

    expect(screen.getByText("Ctrl+Enter")).toBeInTheDocument()
    expect(screen.queryByText("⌘↵")).toBeNull()
  })
})
