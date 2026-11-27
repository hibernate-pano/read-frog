export const MARGIN = 25

export const MIN_SELECTION_OVERLAY_OPACITY = 1
export const MAX_SELECTION_OVERLAY_OPACITY = 100
export const DEFAULT_SELECTION_OVERLAY_OPACITY = 100

/** The lazy iframe trigger replays the gesture after React installs its listeners. */
export const DEFERRED_SELECTION_OPEN_EVENT = "read-frog:deferred-selection-open"
export const SELECTION_TOOLBAR_READY_EVENT = "read-frog:selection-toolbar-ready"
/**
 * Fired on `window` when a selection shortcut runs and stops its key from reaching the page.
 * The paragraph hotkey (host content script) would otherwise see only the modifier it shares
 * with that shortcut, and translate the hovered paragraph when it is released.
 */
export const SELECTION_SHORTCUT_CLAIMED_EVENT = "read-frog:selection-shortcut-claimed"

export interface DeferredSelectionOpenDetail {
  text: string
  x: number
  y: number
}

declare global {
  interface Window {
    __READ_FROG_SELECTION_TOOLBAR_READY__?: boolean
  }
}
