import type { ModalDialogHostController } from "./modal-dialog-host"
import type { SelectionVerticalBounds } from "./positioning"
import type { DeferredSelectionOpenDetail } from "@/utils/constants/selection"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { configAtom } from "@/utils/atoms/config"
import { NOTRANSLATE_CLASS } from "@/utils/constants/dom-labels"
import {
  DEFERRED_SELECTION_OPEN_EVENT,
  SELECTION_TOOLBAR_READY_EVENT,
} from "@/utils/constants/selection"
import {
  SELECTION_CONTENT_OVERLAY_LAYERS,
  SELECTION_CONTENT_OVERLAY_ROOT_ATTRIBUTE,
} from "@/utils/constants/selection-overlay-layers"
import { cn } from "@/utils/styles/utils"
import { urlMatchesPattern } from "@/utils/url-pattern"
import { buildContextSnapshot, normalizeSelectedText, readSelectionSnapshot } from "../utils"
import {
  clearSelectionStateAtom,
  isSelectionToolbarHiddenUntilReloadAtom,
  isSelectionToolbarOpenAtom,
  setSelectionStateAtom,
} from "./atoms"
import { SelectionPopupCard } from "./card"
import { createModalDialogHostController } from "./modal-dialog-host"
import {
  collectSelectionScrollTargets,
  createSelectionAnchorTracker,
  getSelectionDirection,
  getToolbarViewportPosition,
  getViewportRect,
  measureSelectionAnchor,
  SelectionDirection,
  viewportPointToHostPoint,
} from "./positioning"
import { useSelectionPopup } from "./provider"
import { SelectionPopupTrigger } from "./trigger"

/** The gap the popup keeps from the viewport's edges, in px. */
const VIEWPORT_MARGIN = 8

const SELECTION_GUARD_INTERACTIVE_SELECTOR = [
  "button",
  '[role="button"]',
  "a[href]",
  "input",
  "textarea",
  "select",
  "summary",
  "video",
].join(", ")

const SELECTION_OVERLAY_ROOT_SELECTOR = `[${SELECTION_CONTENT_OVERLAY_ROOT_ATTRIBUTE}]`

function getInteractiveGuardTarget(event: MouseEvent) {
  const eventPath = event.composedPath()

  for (const node of eventPath) {
    if (!(node instanceof Element)) {
      continue
    }

    if (node.matches(SELECTION_GUARD_INTERACTIVE_SELECTOR)) {
      return node
    }

    const closestInteractive = node.closest(SELECTION_GUARD_INTERACTIVE_SELECTOR)
    if (closestInteractive) {
      return closestInteractive
    }
  }

  if (!(event.target instanceof Element)) {
    return null
  }

  if (event.target.matches(SELECTION_GUARD_INTERACTIVE_SELECTOR)) {
    return event.target
  }

  return event.target.closest(SELECTION_GUARD_INTERACTIVE_SELECTOR)
}

function getSelectionOverlayShadowRoot(overlayContainer: HTMLElement | null) {
  const root = overlayContainer?.getRootNode()
  return root instanceof ShadowRoot ? root : null
}

function getNearestSelectionOverlayElement(node: Node | null) {
  let current: Node | null = node

  while (current) {
    if (current instanceof Element) {
      return current
    }

    const root = current.getRootNode()
    current = current.parentNode ?? (root instanceof ShadowRoot ? root.host : null)
  }

  return null
}

function isNodeDirectlyInsideSelectionOverlay(
  node: Node,
  overlayContainer: HTMLElement | null,
  overlayShadowRoot: ShadowRoot | null,
) {
  if (overlayContainer?.contains(node)) {
    return true
  }

  const overlayElement = getNearestSelectionOverlayElement(node)
  if (overlayElement?.closest(SELECTION_OVERLAY_ROOT_SELECTOR)) {
    return true
  }

  if (!overlayShadowRoot) {
    return false
  }

  return node === overlayShadowRoot || node.getRootNode() === overlayShadowRoot
}

function isNodeInsideSelectionOverlay(
  node: Node | null,
  overlayContainer: HTMLElement | null,
  overlayShadowRoot: ShadowRoot | null,
) {
  // A shadow root nested inside the overlay hides its nodes from `contains`,
  // `closest` and the root check, so each enclosing shadow host is checked in
  // turn.
  let current = node
  while (current) {
    if (isNodeDirectlyInsideSelectionOverlay(current, overlayContainer, overlayShadowRoot)) {
      return true
    }

    const root = current.getRootNode()
    current = root instanceof ShadowRoot ? root.host : null
  }

  return false
}

function collectSelectionBoundaryNodes(selection: Selection) {
  const boundaryNodes = new Set<Node>()

  if (selection.anchorNode) {
    boundaryNodes.add(selection.anchorNode)
  }

  if (selection.focusNode) {
    boundaryNodes.add(selection.focusNode)
  }

  for (let index = 0; index < selection.rangeCount; index += 1) {
    try {
      const range = selection.getRangeAt(index)
      boundaryNodes.add(range.startContainer)
      boundaryNodes.add(range.endContainer)
    } catch {
      break
    }
  }

  return [...boundaryNodes]
}

function isSelectionInsideSelectionOverlay(
  selection: Selection | null,
  overlayContainer: HTMLElement | null,
  overlayShadowRoot: ShadowRoot | null,
) {
  if (!selection) {
    return false
  }

  return collectSelectionBoundaryNodes(selection).some((node) =>
    isNodeInsideSelectionOverlay(node, overlayContainer, overlayShadowRoot),
  )
}

function isMouseEventInsideSelectionOverlay(
  event: MouseEvent,
  overlayContainer: HTMLElement | null,
  overlayShadowRoot: ShadowRoot | null,
) {
  const eventPath = event.composedPath()

  for (const node of eventPath) {
    if (
      node instanceof Node &&
      isNodeInsideSelectionOverlay(node, overlayContainer, overlayShadowRoot)
    ) {
      return true
    }
  }

  return isNodeInsideSelectionOverlay(
    event.target instanceof Node ? event.target : null,
    overlayContainer,
    overlayShadowRoot,
  )
}

/**
 * Puts the popup above a floating button that shares its z-index: same layer,
 * so DOM order decides, and the selection host is otherwise mounted wherever
 * the loader first put it. Moving the host keeps its shadow root, so the React
 * state survives. A host inside a native dialog stays: it lives in the dialog's
 * top layer, and moving it out would put it behind the dialog's backdrop.
 */
function raiseSelectionHost(container: HTMLElement | null) {
  const root = container?.getRootNode()
  if (!(root instanceof ShadowRoot) || !(root.host instanceof HTMLElement)) {
    return
  }

  if (root.host.parentElement === document.body) {
    document.body.appendChild(root.host)
  }
}

export function SelectionToolbar() {
  const tooltipRef = useRef<HTMLDivElement>(null)
  const tooltipContainerRef = useRef<HTMLDivElement>(null)
  const selectionPositionRef = useRef<{ x: number; y: number } | null>(null) // store selection position (base position without direction offset)
  const selectionStartRef = useRef<{ x: number; y: number } | null>(null) // store selection start position
  const selectionDirectionRef = useRef<SelectionDirection>(SelectionDirection.BOTTOM_RIGHT) // store selection direction
  const selectionAnchorTrackerRef = useRef<ReturnType<typeof createSelectionAnchorTracker>>(null)
  // How far the selection reaches up and down, which a toolbar pinned above or
  // below it clears. Remeasured with the anchor; kept while the selection has
  // no geometry, like the anchor.
  const selectionBoundsRef = useRef<SelectionVerticalBounds | null>(null)
  const selectionScrollTargetsRef = useRef<Array<Element | ShadowRoot>>([])
  const modalDialogHostControllerRef = useRef<ModalDialogHostController>(null)
  const isPointerDownInsideOverlayRef = useRef(false)
  const preserveSelectionStateRef = useRef(false)
  // The selection left the viewport: the popup fades out but stays open, and
  // fades back in when the selection scrolls back.
  const [isAnchorOffscreen, setIsAnchorOffscreen] = useState(false)
  // Bumped on every new selection so the placement effect runs even when the
  // popup was already visible and React would otherwise see no dependency
  // change (a second selection while the popup stays on screen).
  const [placementNonce, setPlacementNonce] = useState(0)
  const [isSelectionToolbarOpen, setIsSelectionToolbarOpen] = useAtom(isSelectionToolbarOpenAtom)
  const setSelectionState = useSetAtom(setSelectionStateAtom)
  const clearSelectionState = useSetAtom(clearSelectionStateAtom)
  const config = useAtomValue(configAtom)
  const { selectionToolbar } = config
  const placement = selectionToolbar.placement
  const isHiddenUntilReload = useAtomValue(isSelectionToolbarHiddenUntilReloadAtom)
  const { isCardOpen, closeCard, openRequest } = useSelectionPopup()
  const isHiddenOnPage =
    isHiddenUntilReload ||
    selectionToolbar.disabledSelectionToolbarPatterns?.some((pattern) =>
      urlMatchesPattern(window.location.href, pattern),
    )
  // The toolbar has exactly one thing to show in this build: translate the
  // selection. Switched off, there is nothing to show.
  const hasAnyShownItem = selectionToolbar.features.translate.enabled
  const isPopupEnabled = selectionToolbar.enabled && !isHiddenOnPage && hasAnyShownItem
  const isPopupVisible = isPopupEnabled && (isSelectionToolbarOpen || isCardOpen)

  const placeHostForSelection = useCallback(
    (ranges: Parameters<ModalDialogHostController["placeForRanges"]>[0]) => {
      const root = tooltipContainerRef.current?.getRootNode()
      if (!(root instanceof ShadowRoot) || !(root.host instanceof HTMLElement)) {
        return
      }

      modalDialogHostControllerRef.current ??= createModalDialogHostController(root.host)
      modalDialogHostControllerRef.current.placeForRanges(ranges)
    },
    [],
  )

  useEffect(
    () => () => {
      modalDialogHostControllerRef.current?.dispose()
      modalDialogHostControllerRef.current = null
    },
    [],
  )

  const updatePosition = useCallback(
    ({ remeasureSelection = false }: { remeasureSelection?: boolean } = {}) => {
      const tooltip = tooltipRef.current
      const viewportHost = tooltipContainerRef.current
      const selectionPosition = selectionPositionRef.current

      if (!isPopupVisible || !tooltip || !viewportHost || !selectionPosition) {
        return
      }

      const viewport = getViewportRect()
      const tracker = selectionAnchorTrackerRef.current

      if (remeasureSelection && tracker) {
        const measurement = measureSelectionAnchor(tracker, viewport)

        if (measurement.status === "invalid") {
          selectionAnchorTrackerRef.current = null
          selectionBoundsRef.current = null
          selectionScrollTargetsRef.current = []
          selectionPositionRef.current = null
          setIsAnchorOffscreen(false)
          clearSelectionState()
          setIsSelectionToolbarOpen(false)
          closeCard()
          return
        }

        selectionAnchorTrackerRef.current = measurement.tracker
        selectionPositionRef.current = measurement.anchor
        setIsAnchorOffscreen(measurement.status === "offscreen")
        if (measurement.bounds) {
          selectionBoundsRef.current = measurement.bounds
        }
      }

      const nextSelectionPosition = selectionPositionRef.current
      if (!nextSelectionPosition) {
        return
      }

      const tooltipRect = tooltip.getBoundingClientRect()
      const viewportPosition = getToolbarViewportPosition(
        selectionDirectionRef.current,
        nextSelectionPosition,
        {
          width: tooltipRect.width || tooltip.offsetWidth,
          height: tooltipRect.height || tooltip.offsetHeight,
        },
        viewport,
        VIEWPORT_MARGIN,
        placement,
        selectionBoundsRef.current,
      )
      const hostPosition = viewportPointToHostPoint(viewportPosition, viewportHost)

      tooltip.style.top = `${hostPosition.y}px`
      tooltip.style.left = `${hostPosition.x}px`
    },
    [clearSelectionState, closeCard, isPopupVisible, placement, setIsSelectionToolbarOpen],
  )

  // A shortcut or context-menu open carries its own anchor and selection; they
  // replace whatever the last pointer selection left, so the card and the
  // trigger share one placement algorithm.
  useLayoutEffect(() => {
    if (!isCardOpen || !openRequest) {
      return
    }

    selectionPositionRef.current = openRequest.anchor
    selectionAnchorTrackerRef.current = createSelectionAnchorTracker(
      openRequest.session.selectionSnapshot.ranges,
      openRequest.anchor,
    )
    selectionBoundsRef.current = null
    selectionScrollTargetsRef.current = collectSelectionScrollTargets(
      openRequest.session.selectionSnapshot.ranges,
    )
    updatePosition({ remeasureSelection: true })
  }, [isCardOpen, openRequest, updatePosition])

  useLayoutEffect(() => {
    updatePosition({ remeasureSelection: true })
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the dependencies are re-run triggers, not values the effect body reads
  }, [updatePosition, isCardOpen, placementNonce])

  // Same layer as the page's floating button: the host goes last in the body
  // when the popup opens.
  useLayoutEffect(() => {
    if (isPopupVisible) {
      raiseSelectionHost(tooltipContainerRef.current)
    }
  }, [isPopupVisible])

  useEffect(() => {
    if (!isPopupVisible) {
      return undefined
    }

    let animationFrameId: number | null = null
    const schedulePositionUpdate = () => {
      if (animationFrameId !== null) {
        return
      }

      animationFrameId = requestAnimationFrame(() => {
        animationFrameId = null
        updatePosition({ remeasureSelection: true })
      })
    }

    const captureScrollOptions: AddEventListenerOptions = { capture: true, passive: true }
    const passiveOptions: AddEventListenerOptions = { passive: true }
    const selectionScrollTargets = selectionScrollTargetsRef.current
    const visualViewport = window.visualViewport
    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedulePositionUpdate)

    document.addEventListener("scroll", schedulePositionUpdate, captureScrollOptions)
    window.addEventListener("scroll", schedulePositionUpdate, passiveOptions)
    window.addEventListener("resize", schedulePositionUpdate)
    visualViewport?.addEventListener("scroll", schedulePositionUpdate, passiveOptions)
    visualViewport?.addEventListener("resize", schedulePositionUpdate)
    selectionScrollTargets.forEach((target) =>
      target.addEventListener("scroll", schedulePositionUpdate, captureScrollOptions),
    )
    if (tooltipRef.current) {
      resizeObserver?.observe(tooltipRef.current)
    }

    return () => {
      document.removeEventListener("scroll", schedulePositionUpdate, true)
      window.removeEventListener("scroll", schedulePositionUpdate)
      window.removeEventListener("resize", schedulePositionUpdate)
      visualViewport?.removeEventListener("scroll", schedulePositionUpdate)
      visualViewport?.removeEventListener("resize", schedulePositionUpdate)
      selectionScrollTargets.forEach((target) =>
        target.removeEventListener("scroll", schedulePositionUpdate, true),
      )
      resizeObserver?.disconnect()
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId)
      }
    }
  }, [isPopupVisible, updatePosition])

  useEffect(() => {
    const dismissPopup = () => {
      setIsAnchorOffscreen(false)
      setIsSelectionToolbarOpen(false)
      closeCard()
    }

    // Esc closes the card and the trigger. The page keeps the selection, so a
    // shortcut can still translate it.
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return
      }

      if (isCardOpen) {
        dismissPopup()
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur()
        }
        return
      }

      if (isSelectionToolbarOpen) {
        dismissPopup()
      }
    }

    // A press inside an iframe never reaches this document; closing on the
    // window's blur into the frame keeps the popup from hanging around.
    const handleWindowBlur = () => {
      if (document.activeElement instanceof HTMLIFrameElement) {
        dismissPopup()
      }
    }

    document.addEventListener("keydown", handleKeyDown, true)
    window.addEventListener("blur", handleWindowBlur)
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true)
      window.removeEventListener("blur", handleWindowBlur)
    }
  }, [closeCard, isCardOpen, isSelectionToolbarOpen, setIsSelectionToolbarOpen])

  useEffect(() => {
    const handleMouseUp = (e: MouseEvent) => {
      if (isPointerDownInsideOverlayRef.current) {
        isPointerDownInsideOverlayRef.current = false
        preserveSelectionStateRef.current = true
        return
      }

      const interactiveTarget = getInteractiveGuardTarget(e)

      // Use requestAnimationFrame to delay selection check
      // This ensures selectionchange event fires first if text selection was cleared
      requestAnimationFrame(() => {
        const isInputOrTextarea =
          document.activeElement instanceof HTMLInputElement ||
          document.activeElement instanceof HTMLTextAreaElement

        if (isInputOrTextarea && e.target !== document.activeElement) {
          return
        }

        // check if there is text selected
        const selection = window.getSelection()
        const overlayShadowRoot = getSelectionOverlayShadowRoot(tooltipContainerRef.current)

        if (
          isSelectionInsideSelectionOverlay(
            selection,
            tooltipContainerRef.current,
            overlayShadowRoot,
          )
        ) {
          preserveSelectionStateRef.current = true
          return
        }

        const selectionSnapshot = readSelectionSnapshot(selection)

        // https://github.com/mengxi-ream/read-frog/issues/547
        // https://github.com/mengxi-ream/read-frog/pull/790
        if (
          !isInputOrTextarea &&
          interactiveTarget &&
          !selection?.containsNode(interactiveTarget, true)
        ) {
          return
        }

        if (selectionSnapshot) {
          preserveSelectionStateRef.current = false
          // Enter a native modal's top layer before React measures or shows the toolbar.
          placeHostForSelection(selectionSnapshot.ranges)
          setSelectionState({
            selection: selectionSnapshot,
            context: buildContextSnapshot(selectionSnapshot),
          })
          if (selectionStartRef.current) {
            // Get selection start and end positions
            const startX = selectionStartRef.current.x
            const startY = selectionStartRef.current.y
            const endX = e.clientX
            const endY = e.clientY

            // Determine and store selection direction
            selectionDirectionRef.current = getSelectionDirection(startX, startY, endX, endY)
          } else {
            selectionDirectionRef.current = SelectionDirection.BOTTOM_RIGHT
          }

          const selectionPosition = { x: e.clientX, y: e.clientY }
          selectionPositionRef.current = selectionPosition
          selectionAnchorTrackerRef.current = createSelectionAnchorTracker(
            selectionSnapshot.ranges,
            selectionPosition,
          )
          selectionBoundsRef.current = null
          selectionScrollTargetsRef.current = collectSelectionScrollTargets(
            selectionSnapshot.ranges,
          )
          setIsAnchorOffscreen(false)
          // A new selection replaces the open card with the trigger.
          closeCard()
          setIsSelectionToolbarOpen(true)
          setPlacementNonce((nonce) => nonce + 1)
        }
      })
    }

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button === 2) {
        return
      }

      const overlayShadowRoot = getSelectionOverlayShadowRoot(tooltipContainerRef.current)
      isPointerDownInsideOverlayRef.current = isMouseEventInsideSelectionOverlay(
        e,
        tooltipContainerRef.current,
        overlayShadowRoot,
      )

      if (isPointerDownInsideOverlayRef.current) {
        preserveSelectionStateRef.current = true
        return
      }

      preserveSelectionStateRef.current = false

      // Record selection start position
      selectionStartRef.current = { x: e.clientX, y: e.clientY }
      selectionPositionRef.current = null
      selectionAnchorTrackerRef.current = null
      selectionBoundsRef.current = null
      selectionScrollTargetsRef.current = []
      setIsAnchorOffscreen(false)

      clearSelectionState()
      setIsSelectionToolbarOpen(false)
      closeCard()
    }

    const handleSelectionChange = () => {
      const selection = window.getSelection()
      const overlayShadowRoot = getSelectionOverlayShadowRoot(tooltipContainerRef.current)

      if (
        isSelectionInsideSelectionOverlay(selection, tooltipContainerRef.current, overlayShadowRoot)
      ) {
        preserveSelectionStateRef.current = true
        return
      }

      // Once no text is selected, hide the toolbar. A selection across shadow
      // roots can stringify blank (and report isCollapsed) while text is
      // selected, so a blank string is checked by reading the selection. Only
      // then: reading each one would walk a long selection on every change.
      // https://github.com/mengxi-ream/read-frog/issues/2385
      if (
        !selection ||
        (normalizeSelectedText(selection.toString()) === "" && !readSelectionSnapshot(selection))
      ) {
        if (preserveSelectionStateRef.current) {
          return
        }

        clearSelectionState()
        selectionPositionRef.current = null
        selectionAnchorTrackerRef.current = null
        selectionBoundsRef.current = null
        selectionScrollTargetsRef.current = []
        setIsAnchorOffscreen(false)
        setIsSelectionToolbarOpen(false)
        closeCard()
      }
    }

    const handleDeferredSelection = (event: Event) => {
      const detail = (event as CustomEvent<DeferredSelectionOpenDetail>).detail
      if (
        !detail ||
        typeof detail.text !== "string" ||
        !Number.isFinite(detail.x) ||
        !Number.isFinite(detail.y)
      )
        return
      if (window.getSelection()?.toString() !== detail.text) return
      handleMouseUp(new MouseEvent("mouseup", { clientX: detail.x, clientY: detail.y }))
    }

    document.addEventListener("mouseup", handleMouseUp)
    document.addEventListener("mousedown", handleMouseDown)
    document.addEventListener("selectionchange", handleSelectionChange)
    window.addEventListener(DEFERRED_SELECTION_OPEN_EVENT, handleDeferredSelection)
    window.__READ_FROG_SELECTION_TOOLBAR_READY__ = true
    window.dispatchEvent(new CustomEvent(SELECTION_TOOLBAR_READY_EVENT))

    return () => {
      window.__READ_FROG_SELECTION_TOOLBAR_READY__ = false
      window.removeEventListener(DEFERRED_SELECTION_OPEN_EVENT, handleDeferredSelection)
      document.removeEventListener("mouseup", handleMouseUp)
      document.removeEventListener("mousedown", handleMouseDown)
      document.removeEventListener("selectionchange", handleSelectionChange)
    }
  }, [
    clearSelectionState,
    closeCard,
    placeHostForSelection,
    setIsSelectionToolbarOpen,
    setSelectionState,
  ])

  return (
    <div
      ref={tooltipContainerRef}
      className={cn(
        NOTRANSLATE_CLASS,
        // Collapse to 0x0 while idle: a persistent full-viewport fixed layer
        // makes Chrome claim horizontal touch pans on pages using
        // `touch-action: manipulation`, firing pointercancel and breaking
        // touch drag gestures (e.g. carousels) outside the toolbar.
        isPopupVisible
          ? `pointer-events-none fixed inset-0 ${SELECTION_CONTENT_OVERLAY_LAYERS.selectionOverlay}`
          : "pointer-events-none fixed h-0 w-0",
      )}
      {...{ [SELECTION_CONTENT_OVERLAY_ROOT_ATTRIBUTE]: "" }}
    >
      {isPopupEnabled && (
        <div
          ref={tooltipRef}
          inert={!isPopupVisible}
          className={cn(
            `group absolute ${SELECTION_CONTENT_OVERLAY_LAYERS.selectionOverlay} overflow-visible transition-opacity duration-[120ms]`,
            isPopupVisible && !isAnchorOffscreen
              ? "pointer-events-auto opacity-100"
              : "pointer-events-none opacity-0",
          )}
        >
          {isCardOpen ? (
            <SelectionPopupCard />
          ) : (
            // Keyed by the selection: a new trigger remounts, replaying its
            // 100ms enter animation instead of only animating on first mount.
            <SelectionPopupTrigger key={placementNonce} />
          )}
        </div>
      )}
    </div>
  )
}
