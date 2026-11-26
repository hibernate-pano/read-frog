import type { ContextSnapshot, SelectionSnapshot } from "../utils"
import type { Config } from "@/types/config/config"
import type { SelectionTranslationProviderRef } from "@/utils/providers/provider-registry"
import { dequal } from "dequal"
import { atom } from "jotai"
import { selectAtom } from "jotai/utils"
import { configAtom } from "@/utils/atoms/config"
import { createLogger } from "@/utils/logging/logger"
import { onMessage, sendMessage } from "@/utils/message"
import { resolveProviderRefForCapability } from "@/utils/providers/provider-registry"
import { buildContextSnapshot } from "../utils"

const log = createLogger("selection-toolbar/atoms")

export interface SelectionSession {
  id: number
  createdAt: number
  selectionSnapshot: SelectionSnapshot
  contextSnapshot: ContextSnapshot
}

let nextSelectionSessionId = 0

export function createSelectionSession(
  selection: SelectionSnapshot | null,
  context: ContextSnapshot | null,
): SelectionSession | null {
  if (!selection) {
    return null
  }

  const nextContext = context ?? buildContextSnapshot(selection)
  if (!nextContext) {
    return null
  }

  return {
    id: ++nextSelectionSessionId,
    createdAt: Date.now(),
    selectionSnapshot: selection,
    contextSnapshot: nextContext,
  }
}

export const selectionSessionAtom = atom<SelectionSession | null>(null)
export const selectionAtom = atom(
  (get) => get(selectionSessionAtom)?.selectionSnapshot ?? null,
  (_get, set, nextSelection: SelectionSnapshot | null) => {
    if (!nextSelection) {
      set(selectionSessionAtom, null)
      return
    }

    set(
      selectionSessionAtom,
      createSelectionSession(nextSelection, buildContextSnapshot(nextSelection)),
    )
  },
)
export const contextAtom = atom(
  (get) => get(selectionSessionAtom)?.contextSnapshot ?? null,
  (get, set, nextContext: ContextSnapshot | null) => {
    const current = get(selectionSessionAtom)
    set(
      selectionSessionAtom,
      createSelectionSession(current?.selectionSnapshot ?? null, nextContext),
    )
  },
)
export const isSelectionToolbarOpenAtom = atom<boolean>(false)

/**
 * Hidden from its close menu until the page reloads. It changes no setting:
 * the background keeps it for the tab, so the toolbar in every frame of the
 * page follows it, and a reload or a new tab brings the toolbar back. Like a
 * site opt-out, it hides only the bar; shortcuts keep working.
 */
export const isSelectionToolbarHiddenUntilReloadAtom = atom(false)
isSelectionToolbarHiddenUntilReloadAtom.onMount = (setHidden) => {
  // A frame whose toolbar starts after another frame hid it, such as an iframe
  // that loads or navigates later.
  void (async () => {
    if (await sendMessage("isSelectionToolbarHiddenUntilReload", undefined)) setHidden(true)
  })().catch((error) => log.debug("Failed to read the toolbar's hidden state", { error }))
  return onMessage("selectionToolbarHiddenUntilReload", () => setHidden(true))
}

/** Hides the toolbar in this frame at once, then in the tab's other frames. */
export const hideSelectionToolbarUntilReloadAtom = atom(null, (_get, set) => {
  set(isSelectionToolbarHiddenUntilReloadAtom, true)
  void (async () => {
    await sendMessage("hideSelectionToolbarUntilReload", undefined)
  })().catch((error) => log.debug("Failed to hide the toolbar in other frames", { error }))
})

export const selectionContentAtom = atom((get) => get(selectionAtom)?.text ?? null)

export const setSelectionStateAtom = atom(
  null,
  (
    _get,
    set,
    nextState: { selection: SelectionSnapshot | null; context: ContextSnapshot | null },
  ) => {
    set(selectionSessionAtom, createSelectionSession(nextState.selection, nextState.context))
  },
)

export const clearSelectionStateAtom = atom(null, (_get, set) => {
  set(selectionSessionAtom, null)
})

export interface SelectionToolbarTranslateRequestSlice {
  language: Config["language"]
  enableAIContentAware: boolean
  /** Read from config here so the request path never has to touch storage. */
  glossaryEnabled: boolean
  customPromptsConfig: Config["pageTranslation"]["customPromptsConfig"]
  provider: SelectionTranslationProviderRef | null
}

export const selectionToolbarTranslateRequestAtom = selectAtom(
  configAtom,
  (config): SelectionToolbarTranslateRequestSlice => ({
    language: config.language,
    enableAIContentAware: config.pageTranslation.enableAIContentAware,
    glossaryEnabled: config.glossary.enabled,
    customPromptsConfig: config.pageTranslation.customPromptsConfig,
    provider: resolveProviderRefForCapability(
      "selectionTranslation",
      config.providersConfig,
      config.selectionToolbar.features.translate.providerId,
    ),
  }),
  dequal,
)
