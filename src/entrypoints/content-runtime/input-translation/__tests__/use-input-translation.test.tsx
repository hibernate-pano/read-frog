// @vitest-environment jsdom

import { act, cleanup, fireEvent, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useInputTranslation } from "../use-input-translation"

const { translate, config, inputAtom, toastAddMock } = vi.hoisted(() => ({
  translate: vi.fn<(text: string, from: string, to: string) => Promise<string>>(),
  config: {
    enabled: true,
    fromLang: "cmn",
    toLang: "eng",
    enableCycle: false,
    providerId: "test",
    timeThreshold: 300,
  },
  inputAtom: {},
  toastAddMock: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("jotai", () => ({ useAtomValue: (atom: object) => (atom === inputAtom ? config : []) }))
vi.mock("@/utils/atoms/config", () => ({
  configFieldsAtomMap: { inputTranslation: inputAtom },
}))
vi.mock("@/utils/host/translate/translate-variants", () => ({ translateTextForInput: translate }))
vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: { add: toastAddMock, close: vi.fn<() => void>() },
}))

function textarea(shadowDepth = 0) {
  const host = document.createElement("div")
  document.body.append(host)
  let root: HTMLElement | ShadowRoot = host
  for (let depth = 0; depth < shadowDepth; depth++) {
    const nestedHost = document.createElement("div")
    root.append(nestedHost)
    root = nestedHost.attachShadow({ mode: "open" })
  }
  const element = document.createElement("textarea")
  element.value = "你好"
  root.append(element)
  element.focus()
  return element
}

function space(element: HTMLElement) {
  fireEvent.keyDown(element, { key: " ", bubbles: true, composed: true })
  fireEvent.keyUp(element, { key: " ", bubbles: true, composed: true })
}

function reply(text: string) {
  const element = document.createElement("div")
  element.tabIndex = 0
  element.textContent = text.replaceAll("\n", "")
  // jsdom has no layout-backed innerText or isContentEditable.
  Object.defineProperties(element, {
    isContentEditable: { value: true },
    innerText: { value: text, writable: true },
  })
  document.body.append(element)
  element.focus()
  return element
}

function input() {
  const element = document.createElement("input")
  element.value = "你好"
  document.body.append(element)
  element.focus()
  return element
}

/**
 * jsdom's execCommand is an empty stub, so `insertText` would leave the value
 * untouched. Write the value the way the browser does, which lets the caret
 * assertions read a real selection against the real translated length.
 */
function writeValueOnInsertText() {
  const execCommand = vi.fn<(command: string, showUI?: boolean, value?: string) => boolean>(
    (command, _showUI, value) => {
      if (command === "insertText") {
        const active = document.activeElement
        if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
          active.value = value ?? ""
        }
      }
      return true
    },
  )
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    value: execCommand,
  })
  return execCommand
}

describe("input translation across editors", () => {
  beforeEach(() => {
    translate.mockReset().mockResolvedValue("Hello")
    toastAddMock.mockReset()
    config.enableCycle = false
    sessionStorage.clear()
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: vi.fn<() => boolean>(() => true),
    })
    Object.defineProperty(HTMLElement.prototype, "animate", {
      configurable: true,
      value: vi.fn<() => void>(),
    })
  })

  afterEach(() => {
    cleanup()
    document.body.replaceChildren()
    vi.restoreAllMocks()
  })

  it("translates after three space presses in a regular textarea", async () => {
    const element = textarea()
    renderHook(useInputTranslation)
    await act(async () => {
      space(element)
      space(element)
      space(element)
    })
    expect(translate).toHaveBeenCalledWith("你好", "cmn", "eng")
  })

  it("cycles the input direction when the cycle setting is on", async () => {
    config.enableCycle = true
    const element = textarea()
    renderHook(useInputTranslation)
    await act(async () => {
      space(element)
      space(element)
      space(element)
    })

    expect(translate).toHaveBeenCalledWith("你好", "eng", "cmn")
  })

  it.each([1, 2])("translates a focused textarea inside %i shadow roots", async (depth) => {
    const element = textarea(depth)
    renderHook(useInputTranslation)
    await act(async () => {
      space(element)
      space(element)
      space(element)
    })
    expect(translate).toHaveBeenCalledWith("你好", "cmn", "eng")
  })

  it("preserves rich-text paragraph breaks when requesting translation", async () => {
    const element = reply("你好\n\n谢谢分享")
    renderHook(useInputTranslation)
    await act(async () => {
      space(element)
      space(element)
      space(element)
    })
    expect(translate).toHaveBeenCalledWith("你好\n\n谢谢分享", "cmn", "eng")
  })

  it("replaces the reply it translated even when focus has moved on", async () => {
    const pending = Promise.withResolvers<string>()
    translate.mockReturnValueOnce(pending.promise)
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {})
    const first = reply("第一条")
    const second = reply("第二条")
    renderHook(useInputTranslation)
    first.focus()
    await act(async () => {
      space(first)
      space(first)
      space(first)
    })
    second.focus()
    await act(async () => pending.resolve("First reply"))
    expect(post).toHaveBeenCalledWith(
      { type: "READ_FROG_INPUT_REPLACE", text: "First reply" },
      window.location.origin,
    )
    expect(second.innerText).toBe("第二条")
  })

  it("does not replace text the user edited while translation was pending", async () => {
    const pending = Promise.withResolvers<string>()
    translate.mockReturnValueOnce(pending.promise)
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {})
    const element = reply("你好")
    renderHook(useInputTranslation)
    await act(async () => {
      space(element)
      space(element)
      space(element)
    })
    element.innerText = "你好，新内容"
    await act(async () => pending.resolve("Hello"))
    expect(post).not.toHaveBeenCalled()
  })

  it("does not write into another reply after the original editor was removed", async () => {
    const pending = Promise.withResolvers<string>()
    translate.mockReturnValueOnce(pending.promise)
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {})
    const first = reply("第一条")
    const second = reply("第二条")
    renderHook(useInputTranslation)
    first.focus()
    await act(async () => {
      space(first)
      space(first)
      space(first)
    })
    first.remove()
    second.focus()
    await act(async () => pending.resolve("First reply"))
    expect(post).not.toHaveBeenCalled()
    expect(second.innerText).toBe("第二条")
  })

  it("leaves the caret at the end of a translated textarea", async () => {
    const execCommand = writeValueOnInsertText()
    const element = textarea()
    renderHook(useInputTranslation)
    await act(async () => {
      space(element)
      space(element)
      space(element)
    })

    await vi.waitFor(() => expect(element.value).toBe("Hello"))
    expect(element.selectionStart).toBe("Hello".length)
    expect(element.selectionEnd).toBe("Hello".length)
    expect(execCommand).toHaveBeenLastCalledWith("insertText", false, "Hello")
  })

  it("leaves the caret at the end of a translated input", async () => {
    writeValueOnInsertText()
    const element = input()
    renderHook(useInputTranslation)
    await act(async () => {
      space(element)
      space(element)
      space(element)
    })

    await vi.waitFor(() => expect(element.value).toBe("Hello"))
    expect(element.selectionStart).toBe("Hello".length)
    expect(element.selectionEnd).toBe("Hello".length)
  })

  it("leaves the caret at the end of a replaced reply", async () => {
    const pending = Promise.withResolvers<string>()
    translate.mockReturnValueOnce(pending.promise)
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {})
    const element = reply("你好")
    renderHook(useInputTranslation)
    await act(async () => {
      space(element)
      space(element)
      space(element)
    })
    await act(async () => pending.resolve("Hello"))

    expect(post).toHaveBeenCalledWith(
      { type: "READ_FROG_INPUT_REPLACE", text: "Hello" },
      window.location.origin,
    )
    const selection = window.getSelection()
    expect(selection).not.toBeNull()
    expect(selection!.rangeCount).toBe(1)
    expect(selection!.isCollapsed).toBe(true)
    expect(selection!.anchorNode).toBe(element)
    expect(selection!.anchorOffset).toBe(element.childNodes.length)
  })

  it("does not overwrite an input edited while translation was pending", async () => {
    const pending = Promise.withResolvers<string>()
    translate.mockReturnValueOnce(pending.promise)
    writeValueOnInsertText()
    const element = input()
    renderHook(useInputTranslation)
    await act(async () => {
      space(element)
      space(element)
      space(element)
    })
    element.value = "你好，新内容"
    await act(async () => pending.resolve("Hello"))

    expect(element.value).toBe("你好，新内容")
  })

  it("says why a failed run failed", async () => {
    translate.mockRejectedValue(new Error("Incorrect API key provided"))
    const element = textarea()
    renderHook(useInputTranslation)
    await act(async () => {
      space(element)
      space(element)
      space(element)
    })

    await vi.waitFor(() =>
      expect(toastAddMock).toHaveBeenCalledWith({
        type: "error",
        title: "translation.inputTranslationFailed",
        description: "Incorrect API key provided",
        id: "input-translation-failed",
      }),
    )
  })
})
