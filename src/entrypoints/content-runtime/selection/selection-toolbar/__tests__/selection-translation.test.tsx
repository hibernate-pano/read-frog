// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { atom, getDefaultStore } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { StreamPortError } from "@/utils/content-script/port-streaming"
import {
  isSelectionToolbarOpenAtom,
  selectionSessionAtom,
  selectionToolbarTranslateRequestAtom,
} from "../atoms"
import { translateSelection } from "../dispatch"
import { SelectionToolbar } from "../index"
import { SelectionTranslationProvider } from "../provider"

const MOCK_SELECTED_TEXT = "Selected Text"

const streamBackgroundTextMock = vi.hoisted(() => vi.fn<(...args: any[]) => any>())

vi.mock("@/utils/content-script/background-stream-client", () => ({
  streamBackgroundText: streamBackgroundTextMock,
  streamBackgroundStructuredObject: vi.fn<(...args: any[]) => any>(),
}))

// The request path stays real in this file; only the page context it reads and
// the transport it writes to are replaced, so the payload the background would
// receive is what the tests assert on.
vi.mock("@/utils/host/translate/webpage-context", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getOrCreateWebPageContext: async () => null,
}))

vi.mock("@/utils/host/translate/webpage-summary", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getOrGenerateWebPageSummary: async () => null,
}))

vi.mock("@/utils/glossary/active-matcher", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  resolveGlossaryTermsFromCache: () => [],
}))

// The config mock below declares a `configAtom` of its own; the two fields the
// tests drive are re-bound to it.
vi.mock("@/utils/atoms/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/utils/atoms/config")>()
  const configAtom = atom({
    ...actual.configAtom.init,
    selectionToolbar: {
      enabled: true,
      disabledSelectionToolbarPatterns: [],
      opacity: 100,
      features: {
        translate: {
          enabled: true,
          providerId: "openai-compatible-default",
          shortcut: "Alt+T",
        },
      },
    } as any,
  })
  return {
    ...actual,
    configAtom,
    configFieldsAtomMap: {
      ...actual.configFieldsAtomMap,
      selectionToolbar: atom(
        (get) => get(configAtom).selectionToolbar,
        (get, set, selectionToolbar: any) => {
          set(configAtom, { ...get(configAtom), selectionToolbar })
        },
      ),
      providersConfig: atom(
        (get) => get(configAtom).providersConfig,
        (get, set, providersConfig: any) => {
          set(configAtom, { ...get(configAtom), providersConfig })
        },
      ),
    },
  }
})

const store = getDefaultStore()
const DEFAULT_SELECTION_TOOLBAR_CONFIG = store.get(configFieldsAtomMap.selectionToolbar)
const DEFAULT_PROVIDERS_CONFIG = store.get(configFieldsAtomMap.providersConfig)

const createRect = ({
  left,
  top,
  width,
  height,
}: {
  left: number
  top: number
  width: number
  height: number
}) =>
  ({
    x: left,
    y: top,
    top,
    right: left + width,
    bottom: top + height,
    left,
    width,
    height,
    toJSON: () => ({}),
  }) as DOMRect

describe("translateSelection", () => {
  beforeEach(() => {
    streamBackgroundTextMock.mockReset()
  })

  it("sends the resolved provider config with the stream request", async () => {
    streamBackgroundTextMock.mockImplementation((_payload, options) => {
      options.onChunk({ output: "译", thinking: { status: "thinking", text: "" } })
      return Promise.resolve({ output: "译文", thinking: { status: "complete", text: "" } })
    })

    const translateRequest = store.get(selectionToolbarTranslateRequestAtom)
    const provider = translateRequest.provider
    expect(provider).not.toBeNull()
    const onChunk = vi.fn<(...args: any[]) => any>()

    const result = await translateSelection({
      preparedText: "Selected Text",
      provider: provider!,
      translateRequest,
      onChunk,
      registerAbortController: () => {},
    })

    expect(streamBackgroundTextMock).toHaveBeenCalledTimes(1)
    const payload = streamBackgroundTextMock.mock.calls[0]![0]
    expect(payload.providerId).toBe("openai-compatible-default")
    // The background builds the model from this snapshot; without it the
    // request fails before any provider is contacted.
    expect(payload.providerConfig).toEqual(provider!.config)
    expect(payload.providerConfig.id).toBe(provider!.config.id)
    expect(payload.prompt).toContain("Selected Text")
    expect(onChunk).toHaveBeenCalledWith({
      output: "译",
      thinking: { status: "thinking", text: "" },
    })
    expect(result.output).toBe("译文")
  })
})

describe("selection popup with the real request path", () => {
  let originalRequestAnimationFrame: typeof requestAnimationFrame
  let rafCallbacks: FrameRequestCallback[]

  const flushAnimationFrames = async () => {
    await act(async () => {
      const callbacks = [...rafCallbacks]
      rafCallbacks = []
      callbacks.forEach((callback) => callback(0))
    })
  }

  const openCardForSelection = async () => {
    const target = screen.getByTestId("test-element")
    await act(async () => {
      target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 200, clientY: 200 }))
    })
    await flushAnimationFrames()
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "selectionPopup.triggerLabel" }))
    })
  }

  const getCard = () => screen.queryByRole("dialog", { name: "selectionPopup.cardLabel" })

  const renderPopup = () =>
    render(
      <div>
        <SelectionTranslationProvider>
          <SelectionToolbar />
        </SelectionTranslationProvider>
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

  beforeEach(async () => {
    await store.set(
      configFieldsAtomMap.selectionToolbar,
      structuredClone(DEFAULT_SELECTION_TOOLBAR_CONFIG),
    )
    await store.set(configFieldsAtomMap.providersConfig, structuredClone(DEFAULT_PROVIDERS_CONFIG))
    store.set(selectionSessionAtom, null)
    store.set(isSelectionToolbarOpenAtom, false)
    streamBackgroundTextMock.mockReset()

    rafCallbacks = []
    originalRequestAnimationFrame = window.requestAnimationFrame
    window.requestAnimationFrame = vi.fn<(...args: any[]) => any>(
      (callback: FrameRequestCallback) => {
        rafCallbacks.push(callback)
        return 0
      },
    )

    window.getSelection = vi.fn<(...args: any[]) => any>(() => ({
      type: "Range",
      toString: () => MOCK_SELECTED_TEXT,
      getRangeAt: () => ({
        startContainer: document.body,
        startOffset: 0,
        endContainer: document.body,
        endOffset: 1,
      }),
      containsNode: () => true,
    }))

    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value: () => [createRect({ left: 100, top: 100, width: 100, height: 20 })],
    })
    Object.defineProperty(Range.prototype, "getBoundingClientRect", {
      configurable: true,
      value: () => createRect({ left: 100, top: 100, width: 100, height: 20 }),
    })
    Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: 800 })
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 1200 })
  })

  afterEach(() => {
    cleanup()
    window.requestAnimationFrame = originalRequestAnimationFrame
    rafCallbacks = []
    vi.clearAllMocks()
  })

  it("sends one request carrying the provider config and streams the answer into the card", async () => {
    streamBackgroundTextMock.mockImplementation((_payload, options) => {
      options.onChunk({ output: "译", thinking: { status: "thinking", text: "" } })
      return Promise.resolve({ output: "译文", thinking: { status: "complete", text: "" } })
    })

    renderPopup()
    await openCardForSelection()

    await waitFor(() => {
      expect(getCard()).toHaveTextContent("译文")
    })
    expect(streamBackgroundTextMock).toHaveBeenCalledTimes(1)
    const payload = streamBackgroundTextMock.mock.calls[0]![0]
    expect(payload.providerConfig.id).toBe("openai-compatible-default")
    expect(screen.getByRole("button", { name: "selectionPopup.copy" })).toBeInTheDocument()
  })

  it("shows the product fallback, not internal stream wording, when the request fails", async () => {
    // The exact string users saw before the payload carried the provider
    // config; it must never reach the card again.
    streamBackgroundTextMock.mockRejectedValue(
      new StreamPortError({ message: "A text stream requires a provider config" }),
    )

    renderPopup()
    await openCardForSelection()

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("selectionPopup.translationFailed")
    })
    const card = getCard()!
    expect(card).not.toHaveTextContent(/requires a provider config/i)
    expect(card).toHaveTextContent("selectionPopup.errorFallback")
    expect(screen.getByRole("button", { name: "selectionPopup.retry" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "selectionPopup.openSettings" })).toBeNull()
  })

  it("shows the provider's own message and the settings action for an auth failure", async () => {
    streamBackgroundTextMock.mockRejectedValue(
      new StreamPortError({
        message: "401 Invalid API key",
        action: {
          label: "selectionPopup.openSettings",
          url: "chrome-extension://test/options.html#/api-providers",
        },
      }),
    )

    renderPopup()
    await openCardForSelection()

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("401 Invalid API key")
    })
    expect(screen.getByRole("button", { name: "selectionPopup.openSettings" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "selectionPopup.retry" })).toBeInTheDocument()
  })
})
