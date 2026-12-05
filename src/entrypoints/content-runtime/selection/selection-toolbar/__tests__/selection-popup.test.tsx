// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { atom, getDefaultStore } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { SELECTION_CONTENT_OVERLAY_ROOT_ATTRIBUTE } from "@/utils/constants/selection-overlay-layers"
import { isSelectionToolbarOpenAtom, selectionSessionAtom } from "../atoms"
import { SelectionToolbar } from "../index"
import { SelectionTranslationProvider } from "../provider"

const MOCK_SELECTED_TEXT = "Selected Text"

const translateSelectionMock = vi.hoisted(() => vi.fn<(...args: any[]) => any>())
const checkProviderMock = vi.hoisted(() => vi.fn<(...args: any[]) => any>(() => null))

vi.mock("../dispatch", () => ({
  checkSelectionTranslateProvider: checkProviderMock,
  translateSelection: translateSelectionMock,
}))

const mockClipboardWriteText = vi.hoisted(() =>
  vi.fn<(...args: any[]) => any>(() => Promise.resolve()),
)

vi.mock("@/utils/atoms/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/utils/atoms/config")>()
  const configAtom = atom({
    ...actual.configAtom.init,
    providersConfig: [
      {
        id: "openai-compatible-default",
        name: "OpenAI",
        enabled: true,
        provider: "openai-compatible",
        baseURL: "https://api.openai.com/v1",
        apiKey: "x",
        model: "gpt-4o-mini",
      },
    ],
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

function TestPopup() {
  return (
    <SelectionTranslationProvider>
      <SelectionToolbar />
    </SelectionTranslationProvider>
  )
}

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

describe("selection popup", () => {
  let originalRequestAnimationFrame: typeof requestAnimationFrame
  let rafCallbacks: FrameRequestCallback[]
  let selectionText: string
  let abortedSignals: AbortSignal[]

  const flushAnimationFrames = async () => {
    await act(async () => {
      const callbacks = [...rafCallbacks]
      rafCallbacks = []
      callbacks.forEach((callback) => callback(0))
    })
  }

  const selectText = async (target: Element, clientX = 200, clientY = 200) => {
    const mouseUpEvent = new MouseEvent("mouseup", {
      bubbles: true,
      clientX,
      clientY,
    })
    await act(async () => {
      target.dispatchEvent(mouseUpEvent)
    })
    await flushAnimationFrames()
  }

  const getTooltipWrapper = () => document.querySelector<HTMLElement>(".absolute.z-2147483647")
  const getTrigger = () => screen.queryByRole("button", { name: "selectionPopup.triggerLabel" })
  const getCard = () => screen.queryByRole("dialog", { name: "selectionPopup.cardLabel" })

  beforeEach(async () => {
    await store.set(
      configFieldsAtomMap.selectionToolbar,
      structuredClone(DEFAULT_SELECTION_TOOLBAR_CONFIG),
    )
    // The atoms live in the module-level store and outlive a test's tree.
    store.set(selectionSessionAtom, null)
    store.set(isSelectionToolbarOpenAtom, false)
    checkProviderMock.mockReturnValue(null)
    translateSelectionMock.mockReset()
    mockClipboardWriteText.mockClear()
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: mockClipboardWriteText },
    })
    abortedSignals = []

    rafCallbacks = []
    originalRequestAnimationFrame = window.requestAnimationFrame
    window.requestAnimationFrame = vi.fn<(...args: any[]) => any>(
      (callback: FrameRequestCallback) => {
        rafCallbacks.push(callback)
        return 0
      },
    )

    selectionText = MOCK_SELECTED_TEXT
    window.getSelection = vi.fn<(...args: any[]) => any>(() => ({
      type: selectionText ? "Range" : "Caret",
      toString: () => selectionText,
      getRangeAt: () => ({
        startContainer: document.body,
        startOffset: 0,
        endContainer: document.body,
        endOffset: selectionText ? 1 : 0,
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
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it("shows only the 32px trigger after a pointer selection", async () => {
    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))

    const trigger = getTrigger()
    expect(trigger).toBeInTheDocument()
    expect(trigger).toHaveClass("h-8")
    expect(getCard()).toBeNull()
    expect(getTooltipWrapper()).toHaveClass("opacity-100", "pointer-events-auto")
    // Nothing runs until the user asks for a translation.
    expect(translateSelectionMock).not.toHaveBeenCalled()
  })

  it("opens the card on the trigger's anchor and streams the translation", async () => {
    translateSelectionMock.mockImplementation(async (args) => {
      args.registerAbortController(new AbortController())
      args.onChunk({ output: "译", thinking: null })
      return { output: "译文", thinking: null }
    })

    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))
    const positionBefore = {
      left: getTooltipWrapper()?.style.left,
      top: getTooltipWrapper()?.style.top,
    }

    await act(async () => {
      fireEvent.click(getTrigger()!)
    })

    const card = getCard()
    expect(card).toBeInTheDocument()
    expect(card).toHaveTextContent(MOCK_SELECTED_TEXT)
    // The card takes the trigger's place at the same anchor.
    expect(getTooltipWrapper()?.style.left).toBe(positionBefore.left)
    expect(getTooltipWrapper()?.style.top).toBe(positionBefore.top)
    expect(translateSelectionMock).toHaveBeenCalledTimes(1)

    await waitFor(() => {
      expect(card).toHaveTextContent("译文")
    })
    expect(screen.getByRole("button", { name: "selectionPopup.copy" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "selectionPopup.retry" })).toBeNull()
  })

  it("opens the card straight from Alt+T without showing the trigger first", async () => {
    translateSelectionMock.mockImplementation(async (args) => {
      args.registerAbortController(new AbortController())
      return { output: "译文", thinking: null }
    })

    render(<TestPopup />)
    expect(getTooltipWrapper()).toHaveClass("opacity-0")

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "t",
          code: "KeyT",
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      )
    })

    expect(getCard()).toBeInTheDocument()
    expect(getTooltipWrapper()).toHaveClass("opacity-100")
    expect(translateSelectionMock).toHaveBeenCalledTimes(1)
  })

  it("closes the card and aborts the stream on Escape", async () => {
    translateSelectionMock.mockImplementation((args) => {
      const controller = new AbortController()
      args.registerAbortController(controller)
      abortedSignals.push(controller.signal)
      return new Promise(() => {})
    })

    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))
    await act(async () => {
      fireEvent.click(getTrigger()!)
    })
    expect(getCard()).toBeInTheDocument()
    expect(abortedSignals[0]?.aborted).toBe(false)

    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      )
    })

    expect(getCard()).toBeNull()
    expect(getTrigger()).toBeInTheDocument()
    expect(abortedSignals[0]?.aborted).toBe(true)
  })

  it("closes the card and aborts the stream on an outside press", async () => {
    translateSelectionMock.mockImplementation((args) => {
      const controller = new AbortController()
      args.registerAbortController(controller)
      abortedSignals.push(controller.signal)
      return new Promise(() => {})
    })

    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))
    await act(async () => {
      fireEvent.click(getTrigger()!)
    })

    await act(async () => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
    })

    expect(getCard()).toBeNull()
    expect(abortedSignals[0]?.aborted).toBe(true)
  })

  it("keeps the card and the selection when the press lands inside it", async () => {
    translateSelectionMock.mockImplementation((args) => {
      const controller = new AbortController()
      args.registerAbortController(controller)
      abortedSignals.push(controller.signal)
      return new Promise(() => {})
    })

    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))
    await act(async () => {
      fireEvent.click(getTrigger()!)
    })

    await act(async () => {
      getCard()!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
    })

    expect(getCard()).toBeInTheDocument()
    expect(abortedSignals[0]?.aborted).toBe(false)
  })

  it("closes the card and aborts the stream when the selection goes away", async () => {
    translateSelectionMock.mockImplementation((args) => {
      const controller = new AbortController()
      args.registerAbortController(controller)
      abortedSignals.push(controller.signal)
      return new Promise(() => {})
    })

    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))
    await act(async () => {
      fireEvent.click(getTrigger()!)
    })

    selectionText = ""
    await act(async () => {
      document.dispatchEvent(new Event("selectionchange"))
    })

    expect(getCard()).toBeNull()
    expect(abortedSignals[0]?.aborted).toBe(true)
  })

  it("shows a retry that restarts the request when the translation fails", async () => {
    translateSelectionMock.mockRejectedValueOnce(new Error("network down"))
    translateSelectionMock.mockImplementationOnce(async (args) => {
      args.registerAbortController(new AbortController())
      return { output: "译文", thinking: null }
    })

    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))
    await act(async () => {
      fireEvent.click(getTrigger()!)
    })

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("selectionPopup.translationFailed")
    })
    const retry = screen.getByRole("button", { name: "selectionPopup.retry" })
    expect(screen.queryByRole("button", { name: "selectionPopup.openSettings" })).toBeNull()

    await act(async () => {
      fireEvent.click(retry)
    })

    await waitFor(() => {
      expect(getCard()).toHaveTextContent("译文")
    })
    expect(translateSelectionMock).toHaveBeenCalledTimes(2)
  })

  it("offers the settings page when auth fails", async () => {
    translateSelectionMock.mockRejectedValueOnce(new Error("401 Unauthorized"))

    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))
    await act(async () => {
      fireEvent.click(getTrigger()!)
    })

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument()
    })
    expect(screen.getByRole("button", { name: "selectionPopup.openSettings" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "selectionPopup.retry" })).toBeInTheDocument()
  })

  it("only points at the settings page when no provider is configured", async () => {
    checkProviderMock.mockReturnValue("providerUnavailable")

    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))
    await act(async () => {
      fireEvent.click(getTrigger()!)
    })

    expect(screen.getByRole("alert")).toHaveTextContent("selectionPopup.providerUnavailable.title")
    expect(screen.getByRole("button", { name: "selectionPopup.openSettings" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "selectionPopup.retry" })).toBeNull()
    expect(translateSelectionMock).not.toHaveBeenCalled()
  })

  it("only points at the settings page when the provider is switched off", async () => {
    checkProviderMock.mockReturnValue("providerDisabled")

    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))
    await act(async () => {
      fireEvent.click(getTrigger()!)
    })

    expect(screen.getByRole("alert")).toHaveTextContent("selectionPopup.providerDisabled.title")
    expect(screen.getByRole("button", { name: "selectionPopup.openSettings" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "selectionPopup.retry" })).toBeNull()
  })

  it("copies the translation and shows a check for 1.2s", async () => {
    translateSelectionMock.mockImplementation(async (args) => {
      args.registerAbortController(new AbortController())
      return { output: "译文", thinking: null }
    })

    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))
    await act(async () => {
      fireEvent.click(getTrigger()!)
    })
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "selectionPopup.copy" })).toBeInTheDocument()
    })

    vi.useFakeTimers()
    try {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "selectionPopup.copy" }))
      })

      expect(mockClipboardWriteText).toHaveBeenCalledWith("译文")
      expect(screen.getByRole("button", { name: "selectionPopup.copied" })).toBeInTheDocument()

      await act(async () => {
        vi.advanceTimersByTime(1200)
      })

      expect(screen.getByRole("button", { name: "selectionPopup.copy" })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it("renders the card inside an overlay root that keeps page presses from clearing the selection", async () => {
    translateSelectionMock.mockImplementation(async (args) => {
      args.registerAbortController(new AbortController())
      return { output: "译文", thinking: null }
    })

    render(
      <div>
        <TestPopup />
        <div data-testid="test-element">{MOCK_SELECTED_TEXT}</div>
      </div>,
    )

    await selectText(screen.getByTestId("test-element"))
    await act(async () => {
      fireEvent.click(getTrigger()!)
    })

    const card = getCard()
    expect(card?.closest(`[${SELECTION_CONTENT_OVERLAY_ROOT_ATTRIBUTE}]`)).not.toBeNull()
  })
})
