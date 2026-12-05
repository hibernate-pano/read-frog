import type { ReactNode } from "react"
import type { SelectionSession } from "./atoms"
import type { SelectionPopupError, SelectionPopupProviderError } from "./error"
import type { ThinkingSnapshot } from "@/types/background-stream"
import { useAtomValue } from "jotai"
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react"
import { toastManager } from "@/components/ui/base-ui/toast"
import { useFeatureOn } from "@/hooks/use-feature-on"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { prepareTranslationText } from "@/utils/host/translate/text-preparation"
import { i18n } from "@/utils/i18n"
import { onMessage } from "@/utils/message"
import { toSelectionPromptContext } from "@/utils/prompts/selection-context"
import { getProviderKeyUnavailableReason } from "@/utils/providers/provider-registry"
import { selectionSessionAtom, selectionToolbarTranslateRequestAtom } from "./atoms"
import { checkSelectionTranslateProvider, translateSelection } from "./dispatch"
import { createSelectionPopupError, isAbortError } from "./error"
import { useSelectionOpenRequestResolver } from "./use-selection-open-request"
import { useSelectionShortcuts } from "./use-selection-shortcuts"

export type SelectionPopupStatus = "loading" | "streaming" | "success" | "error" | "no-provider"

/** How the card was opened, which decides whether it takes the focus. */
export type SelectionPopupOpenedBy = "pointer" | "keyboard" | "menu"

export interface SelectionPopupAnchor {
  x: number
  y: number
}

/**
 * An open the toolbar did not start from its own pointer capture — a shortcut
 * or the context menu. It carries the anchor to place the card at, and a nonce
 * so opening the same selection again places it again.
 */
export interface SelectionPopupOpenRequest {
  nonce: number
  anchor: SelectionPopupAnchor
  session: SelectionSession
}

interface SelectionPopupContextValue {
  isCardOpen: boolean
  status: SelectionPopupStatus
  openedBy: SelectionPopupOpenedBy
  /** The selection as it was when the request was made; the card never re-reads it. */
  sourceText: string
  translatedText: string | undefined
  isThinking: boolean
  error: SelectionPopupError | null
  providerError: SelectionPopupProviderError | null
  /** The provider the translation feature is configured on, for the settings route. */
  providerId: string
  openRequest: SelectionPopupOpenRequest | null
  /** Opens on the selection the toolbar last recorded (a click on the trigger). */
  prepareToolbarOpen: () => void
  closeCard: () => void
  retry: () => void
}

const SelectionPopupContext = createContext<SelectionPopupContextValue | null>(null)

export function useSelectionPopup() {
  const context = use(SelectionPopupContext)
  if (!context) {
    throw new Error("Selection popup components must be used within SelectionTranslationProvider.")
  }

  return context
}

/**
 * The selection popup's state: what is being translated, what the request is
 * doing, and whether the card is open. It renders nothing — the toolbar owns
 * the placement and renders the trigger or the card.
 */
export function SelectionTranslationProvider({ children }: { children: ReactNode }) {
  const selectionSession = useAtomValue(selectionSessionAtom)
  const translateRequest = useAtomValue(selectionToolbarTranslateRequestAtom)
  const providersConfig = useAtomValue(configFieldsAtomMap.providersConfig)
  const selectionToolbar = useAtomValue(configFieldsAtomMap.selectionToolbar)
  const translateOn = useFeatureOn("selectionToolbar.translate")
  const [isCardOpen, setIsCardOpen] = useState(false)
  const [activeSession, setActiveSession] = useState<SelectionSession | null>(null)
  const [openRequest, setOpenRequest] = useState<SelectionPopupOpenRequest | null>(null)
  const [openedBy, setOpenedBy] = useState<SelectionPopupOpenedBy>("pointer")
  const [status, setStatus] = useState<SelectionPopupStatus>("loading")
  const [translatedText, setTranslatedText] = useState<string | undefined>(undefined)
  const [thinking, setThinking] = useState<ThinkingSnapshot | null>(null)
  const [error, setError] = useState<SelectionPopupError | null>(null)
  const [providerError, setProviderError] = useState<SelectionPopupProviderError | null>(null)
  const [runNonce, setRunNonce] = useState(0)
  const abortControllerRef = useRef<AbortController | null>(null)
  const runIdRef = useRef(0)
  const openNonceRef = useRef(0)
  const { resolveContextMenuOpenRequest, resolveShortcutOpenRequest } =
    useSelectionOpenRequestResolver(selectionSession)

  const resetTranslationState = useCallback(() => {
    setStatus("loading")
    setTranslatedText(undefined)
    setThinking(null)
    setError(null)
    setProviderError(null)
  }, [])

  const cancelCurrentTranslation = useCallback((runId?: number) => {
    if (runId !== undefined && runIdRef.current !== runId) {
      return
    }

    runIdRef.current += 1
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
  }, [])

  const closeCard = useCallback(() => {
    cancelCurrentTranslation()
    setIsCardOpen(false)
    setActiveSession(null)
    setOpenRequest(null)
    resetTranslationState()
  }, [cancelCurrentTranslation, resetTranslationState])

  const openCard = useCallback(
    (
      session: SelectionSession | null,
      options: {
        anchor?: SelectionPopupAnchor | null
        openedBy: SelectionPopupOpenedBy
      },
    ) => {
      if (!session) {
        return false
      }

      setActiveSession(session)
      setOpenRequest(
        options.anchor ? { nonce: ++openNonceRef.current, anchor: options.anchor, session } : null,
      )
      setOpenedBy(options.openedBy)
      setIsCardOpen(true)
      // Restarts the run even when the same selection is opened again, as a
      // shortcut pressed while the card is already open does.
      setRunNonce((nonce) => nonce + 1)
      return true
    },
    [],
  )

  const prepareToolbarOpen = useCallback(() => {
    openCard(selectionSession, { openedBy: "pointer" })
  }, [openCard, selectionSession])

  const retry = useCallback(() => {
    resetTranslationState()
    cancelCurrentTranslation()
    setRunNonce((nonce) => nonce + 1)
  }, [cancelCurrentTranslation, resetTranslationState])

  const runTranslation = useCallback(
    async (session: SelectionSession, runId: number) => {
      const preparedText = prepareTranslationText(session.selectionSnapshot.text)

      if (preparedText === "") {
        if (runIdRef.current === runId) {
          closeCard()
        }
        return
      }

      setError(null)
      setProviderError(null)
      setTranslatedText(undefined)
      setThinking(null)

      const provider = translateRequest.provider
      if (providersConfig.length === 0) {
        if (runIdRef.current === runId) {
          setProviderError("noProvider")
          setStatus("no-provider")
        }
        return
      }

      const precheck = checkSelectionTranslateProvider(
        providersConfig,
        selectionToolbar.features.translate.providerId,
      )
      if (precheck) {
        if (runIdRef.current === runId) {
          setProviderError(precheck)
          setStatus("no-provider")
        }
        return
      }

      const selectedProviderConfig = providersConfig.find(
        (providerConfig) => providerConfig.id === selectionToolbar.features.translate.providerId,
      )
      if (
        selectedProviderConfig &&
        getProviderKeyUnavailableReason(selectedProviderConfig) === "missingApiKey"
      ) {
        if (runIdRef.current === runId) {
          setProviderError("keyMissing")
          setStatus("no-provider")
        }
        return
      }

      if (!provider) {
        if (runIdRef.current === runId) {
          setProviderError("providerUnavailable")
          setStatus("no-provider")
        }
        return
      }

      setStatus("loading")

      try {
        const result = await translateSelection({
          preparedText,
          provider,
          translateRequest,
          selectionContext: toSelectionPromptContext(
            session.contextSnapshot.paragraphs,
            session.selectionSnapshot.text,
          ),
          onChunk: (data) => {
            if (runIdRef.current !== runId) {
              return
            }

            setThinking(data.thinking)
            setTranslatedText(data.output || undefined)
            setStatus(data.output ? "streaming" : "loading")
          },
          registerAbortController: (abortController) => {
            abortControllerRef.current = abortController
          },
        })

        if (runIdRef.current === runId) {
          setThinking(result.thinking)
          setTranslatedText(result.output)
          setStatus("success")
        }
      } catch (caughtError) {
        if (!isAbortError(caughtError) && runIdRef.current === runId) {
          setThinking((previous) => (previous?.text ? { ...previous, status: "complete" } : null))
          setError(
            createSelectionPopupError(caughtError, selectionToolbar.features.translate.providerId),
          )
          setStatus("error")
        }
      } finally {
        if (runIdRef.current === runId) {
          abortControllerRef.current = null
        }
      }
    },
    [closeCard, providersConfig, selectionToolbar.features.translate.providerId, translateRequest],
  )

  const startTranslation = useEffectEvent((session: SelectionSession, runId: number) => {
    void runTranslation(session, runId)
  })

  // One request per open, restart, retry or provider change. The cleanup aborts
  // the run it started: closing, switching selections and unmounting all stop
  // the stream instead of leaving it in the background.
  useEffect(() => {
    if (!isCardOpen || !activeSession) {
      return undefined
    }

    const runId = runIdRef.current + 1
    runIdRef.current = runId
    // oxlint-disable-next-line react/set-state-in-effect -- a run is an external stream, and starting it is the effect's job; opening, retrying and a provider change all funnel here so one cleanup aborts them all
    startTranslation(activeSession, runId)

    return () => {
      cancelCurrentTranslation(runId)
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- runNonce and translateRequest are re-run triggers, not values the effect body reads
  }, [activeSession, cancelCurrentTranslation, isCardOpen, runNonce, translateRequest])

  // The shortcut acts on the selection as it is when the key is pressed (the
  // keyboard-only selection the toolbar never saw), and opens straight into the
  // card. Turned off with the translate feature, like the trigger.
  useSelectionShortcuts(
    { translate: translateOn ? selectionToolbar.features.translate.shortcut : undefined },
    (_, session) => {
      const request = resolveShortcutOpenRequest(session)
      if (!request) {
        return false
      }

      return openCard(request.session, { anchor: request.anchor, openedBy: "keyboard" })
    },
  )

  useEffect(() => {
    return onMessage("openSelectionTranslationFromContextMenu", (message) => {
      const request = resolveContextMenuOpenRequest(message.data)
      if (!request) {
        toastManager.add({
          type: "error",
          title: i18n.t("options.selectionToolbar.errors.missingSelection"),
        })
        return
      }

      openCard(request.session, { anchor: request.anchor, openedBy: "menu" })
    })
  }, [openCard, resolveContextMenuOpenRequest])

  const contextValue = useMemo<SelectionPopupContextValue>(
    () => ({
      isCardOpen,
      status,
      openedBy,
      sourceText: activeSession?.selectionSnapshot.text ?? "",
      translatedText,
      isThinking: status === "loading" && Boolean(thinking?.text),
      error,
      providerError,
      providerId: selectionToolbar.features.translate.providerId,
      openRequest,
      prepareToolbarOpen,
      closeCard,
      retry,
    }),
    [
      activeSession,
      closeCard,
      error,
      isCardOpen,
      openRequest,
      openedBy,
      prepareToolbarOpen,
      providerError,
      retry,
      selectionToolbar.features.translate.providerId,
      status,
      thinking,
      translatedText,
    ],
  )

  return <SelectionPopupContext value={contextValue}>{children}</SelectionPopupContext>
}
