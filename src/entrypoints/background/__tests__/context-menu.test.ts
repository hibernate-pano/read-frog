import type { Config } from "@/types/config/config"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { browser, storage } from "#imports"
import { mergeWithArrayOverwrite } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { MENU_ID_SELECTION_TRANSLATE, MENU_ID_TRANSLATE } from "@/utils/context-menu"
import { i18n } from "@/utils/i18n"
import { captureLogs, loggedError, logRecord } from "@/utils/logging/testing"
import { initializeContextMenu, registerContextMenuListeners } from "../context-menu"

// vi.mock factories run during the static imports above, before this module's
// own top-level code, so the mocks they return must be hoisted with them.
const { sendMessageMock, ensureInitializedConfigMock } = vi.hoisted(() => ({
  sendMessageMock: vi.fn<(...args: any[]) => any>(),
  ensureInitializedConfigMock: vi.fn<(...args: any[]) => any>(),
}))
const storageSetItemMock = vi.fn<(...args: any[]) => any>()
const contextMenuClickListeners: Array<(info: any, tab?: any) => Promise<void> | void> = []

vi.mock("@/utils/message", () => ({
  sendMessage: sendMessageMock,
}))

vi.mock("../config", () => ({
  ensureInitializedConfig: ensureInitializedConfigMock,
}))

function createConfig(patch: Partial<Config> = {}): Config {
  return mergeWithArrayOverwrite(DEFAULT_CONFIG, patch)
}

/** The click listener the background registered, as Chrome would call it. */
function clickHandler(): (info: any, tab?: any) => Promise<void> | void {
  const handler = contextMenuClickListeners[0]
  if (!handler) {
    throw new Error("Context menu click listener was not registered")
  }
  return handler
}

describe("background context menu", () => {
  beforeEach(() => {
    contextMenuClickListeners.length = 0
    vi.clearAllMocks()
    sendMessageMock.mockResolvedValue(undefined)

    browser.contextMenus.create = vi.fn<(...args: any[]) => any>()
    browser.contextMenus.removeAll = vi.fn<(...args: any[]) => any>().mockResolvedValue(undefined)
    browser.contextMenus.update = vi.fn<(...args: any[]) => any>().mockResolvedValue(undefined)
    browser.contextMenus.onClicked.addListener = vi.fn<(...args: any[]) => any>((listener) => {
      contextMenuClickListeners.push(listener as (info: any, tab?: any) => Promise<void> | void)
    })

    browser.tabs.query = vi.fn<(...args: any[]) => any>().mockResolvedValue([{ id: 1 }])
    browser.tabs.onActivated.addListener = vi.fn<(...args: any[]) => any>()
    browser.tabs.onUpdated.addListener = vi.fn<(...args: any[]) => any>()
    browser.storage.session.onChanged.addListener = vi.fn<(...args: any[]) => any>()

    storage.watch = vi.fn<(...args: any[]) => any>()
    storage.getItem = vi.fn<(...args: any[]) => any>().mockResolvedValue({ enabled: true })
    storage.setItem = storageSetItemMock
    storageSetItemMock.mockResolvedValue(undefined)

    i18n.t = vi.fn<(...args: any[]) => any>(
      (key: string) =>
        ({
          "contextMenu.translate": "Translate",
          "contextMenu.translateSelection": 'Translate "%s"',
          "contextMenu.showOriginal": "Show Original",
        })[key] ?? key,
    ) as typeof i18n.t
  })

  it("creates the page and selection items when the context menu is enabled", async () => {
    ensureInitializedConfigMock.mockResolvedValue(createConfig())

    await initializeContextMenu()

    expect(browser.contextMenus.removeAll).toHaveBeenCalledOnce()
    expect(browser.contextMenus.create).toHaveBeenNthCalledWith(1, {
      id: MENU_ID_TRANSLATE,
      title: "Translate",
      contexts: ["page"],
    })
    expect(browser.contextMenus.create).toHaveBeenNthCalledWith(2, {
      id: MENU_ID_SELECTION_TRANSLATE,
      title: 'Translate "%s"',
      contexts: ["selection"],
    })
    expect(browser.contextMenus.update).toHaveBeenCalledWith(MENU_ID_TRANSLATE, {
      title: "Show Original",
    })
  })

  it("removes menu items without recreating them when the context menu is disabled", async () => {
    ensureInitializedConfigMock.mockResolvedValue(createConfig({ contextMenu: { enabled: false } }))

    await initializeContextMenu()

    expect(browser.contextMenus.removeAll).toHaveBeenCalledOnce()
    expect(browser.contextMenus.create).not.toHaveBeenCalled()
    expect(browser.contextMenus.update).not.toHaveBeenCalled()
  })

  it("leaves the page item out while page translation is off", async () => {
    ensureInitializedConfigMock.mockResolvedValue(
      createConfig({ pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, enabled: false } }),
    )

    await initializeContextMenu()

    const createdIds = vi.mocked(browser.contextMenus.create).mock.calls.map(([item]) => item.id)
    expect(createdIds).toEqual([MENU_ID_SELECTION_TRANSLATE])
    expect(browser.contextMenus.update).not.toHaveBeenCalled()
  })

  it("waits until the background is ready before rebuilding the menu on a config change", async () => {
    let configWatcher: ((config: Config) => Promise<void>) | undefined
    storage.watch = vi.fn<(...args: any[]) => any>((_key, callback) => {
      configWatcher = callback
    })
    const { promise: ready, resolve: markReady } = Promise.withResolvers<void>()
    registerContextMenuListeners(() => ready)
    if (!configWatcher) {
      throw new Error("Config watcher was not registered")
    }

    const rebuilt = configWatcher(createConfig())
    await Promise.resolve()
    expect(browser.contextMenus.removeAll).not.toHaveBeenCalled()

    markReady()
    await rebuilt
    expect(browser.contextMenus.create).toHaveBeenCalledWith({
      id: MENU_ID_TRANSLATE,
      title: "Translate",
      contexts: ["page"],
    })
  })

  it("records a scoped user refusal when the translate menu disables translation", async () => {
    registerContextMenuListeners(async () => {})

    // storage.getItem defaults to { enabled: true }, so this click toggles off.
    await clickHandler()(
      { menuItemId: MENU_ID_TRANSLATE },
      { id: 5, url: "https://example.com/articles/1" },
    )

    expect(storageSetItemMock).toHaveBeenCalledWith("session:translationState.5", {
      enabled: false,
      userDisabled: true,
      origin: "https://example.com",
    })
  })

  it("routes selection menu clicks to the matching tab and frame", async () => {
    registerContextMenuListeners(async () => {})

    await clickHandler()(
      {
        menuItemId: MENU_ID_SELECTION_TRANSLATE,
        selectionText: "Selected text",
        frameId: 7,
      },
      { id: 5 },
    )

    expect(sendMessageMock).toHaveBeenCalledWith(
      "openSelectionTranslationFromContextMenu",
      { selectionText: "Selected text" },
      { tabId: 5, frameId: 7 },
    )
  })

  it("trims the selection before asking the frame to translate it", async () => {
    registerContextMenuListeners(async () => {})

    await clickHandler()(
      { menuItemId: MENU_ID_SELECTION_TRANSLATE, selectionText: "  Selected text\n", frameId: 0 },
      { id: 5 },
    )

    expect(sendMessageMock).toHaveBeenCalledWith(
      "openSelectionTranslationFromContextMenu",
      { selectionText: "Selected text" },
      { tabId: 5, frameId: 0 },
    )
  })

  it("does nothing for a selection click with no text", async () => {
    registerContextMenuListeners(async () => {})

    await clickHandler()(
      { menuItemId: MENU_ID_SELECTION_TRANSLATE, selectionText: "   " },
      { id: 5 },
    )

    expect(sendMessageMock).not.toHaveBeenCalled()
  })

  it("logs a warning when the clicked tab has no content script to receive the action", async () => {
    const noReceiver = new Error("Could not establish connection. Receiving end does not exist.")
    sendMessageMock.mockRejectedValue(noReceiver)
    const logs = captureLogs()
    registerContextMenuListeners(async () => {})

    const tab = { id: 5, url: "chrome://version/" }
    // storage.getItem defaults to { enabled: true }, so this click toggles off
    // and sends both the state change and the toggle request.
    await clickHandler()({ menuItemId: MENU_ID_TRANSLATE }, tab)
    await clickHandler()({ menuItemId: MENU_ID_SELECTION_TRANSLATE, selectionText: "Text" }, tab)
    // The sends are not awaited, so let their rejections reach the handlers.
    await Promise.resolve()

    expect(sendMessageMock).toHaveBeenCalledTimes(3)
    expect(logs).toHaveLength(3)
    expect(logs).toContainEqual(
      logRecord("warn", "Failed to deliver context menu action to the tab", {
        error: loggedError(noReceiver.message),
      }),
    )
  })
})
