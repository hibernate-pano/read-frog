// @vitest-environment jsdom
import type { ContentScriptContext } from "#imports"
import { act, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { getLocalConfigMock, isSiteEnabledMock, initI18nMock, useInputTranslationMock } = vi.hoisted(
  () => ({
    getLocalConfigMock: vi.fn<() => Promise<unknown>>(),
    isSiteEnabledMock: vi.fn<() => boolean>(),
    initI18nMock: vi.fn<() => Promise<void>>(),
    useInputTranslationMock: vi.fn<() => void>(),
  }),
)

vi.mock("@/utils/config/storage", () => ({ getLocalConfig: getLocalConfigMock }))
vi.mock("@/utils/site-control", () => ({
  clearEffectiveSiteControlUrl: vi.fn<() => void>(),
  getEffectiveSiteControlUrl: () => "https://example.com/page",
  isSiteEnabled: isSiteEnabledMock,
}))
vi.mock("@/utils/i18n", () => ({ initI18n: initI18nMock }))
vi.mock("../use-input-translation", () => ({ useInputTranslation: useInputTranslationMock }))

const { runInputTranslationContent } = await import("../main")

function createContext() {
  const invalidated: Array<() => void> = []
  const ctx = {
    onInvalidated: (callback: () => void) => {
      invalidated.push(callback)
    },
  } as unknown as ContentScriptContext
  return { ctx, invalidated }
}

describe("input-translation part", () => {
  beforeEach(() => {
    window.__READ_FROG_INPUT_TRANSLATION_INJECTED__ = undefined
    getLocalConfigMock.mockResolvedValue({ uiLanguage: "en" })
    isSiteEnabledMock.mockReturnValue(true)
    initI18nMock.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it("mounts the triple-space listener once the site is enabled", async () => {
    const { ctx } = createContext()

    await act(async () => {
      await runInputTranslationContent(ctx)
    })

    await waitFor(() => expect(useInputTranslationMock).toHaveBeenCalled())
    expect(initI18nMock).toHaveBeenCalledWith("en")
    expect(window.__READ_FROG_INPUT_TRANSLATION_INJECTED__).toBe(true)
  })

  it("mounts nothing on a site the reader switched the extension off for", async () => {
    const { ctx } = createContext()
    isSiteEnabledMock.mockReturnValue(false)

    await act(async () => {
      await runInputTranslationContent(ctx)
    })

    expect(useInputTranslationMock).not.toHaveBeenCalled()
    expect(window.__READ_FROG_INPUT_TRANSLATION_INJECTED__).toBe(false)
  })

  it("does not mount twice, and frees the frame when invalidated", async () => {
    const { ctx, invalidated } = createContext()

    await act(async () => {
      await runInputTranslationContent(ctx)
    })
    await act(async () => {
      await runInputTranslationContent(ctx)
    })

    await waitFor(() => expect(useInputTranslationMock).toHaveBeenCalledTimes(1))

    act(() => {
      for (const callback of invalidated) callback()
    })

    expect(window.__READ_FROG_INPUT_TRANSLATION_INJECTED__).toBe(false)
  })
})
