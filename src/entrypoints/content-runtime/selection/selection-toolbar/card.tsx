import type { ReactNode } from "react"
import { IconAlertCircle } from "@tabler/icons-react"
import { useLayoutEffect, useRef } from "react"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { cn } from "@/utils/styles/utils"
import { SelectionCopyButton } from "./copy-button"
import { getOpenProviderSettingsAction, getSelectionPopupProviderErrorDetail } from "./error"
import { useSelectionPopup } from "./provider"

const SURFACE_CLASS =
  "rounded-lg border border-[var(--rf-glass-line-strong)] bg-[var(--rf-glass-fill-solid)] text-[var(--rf-glass-foreground)] shadow-[var(--rf-glass-highlight),0_12px_32px_-12px_oklch(0_0_0/55%)]"

const FOCUS_RING_CLASS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60"

const TEXT_DIRECTION_CLASS = "[overflow-wrap:anywhere] [unicode-bidi:plaintext]"

function openProviderSettings(providerId: string) {
  void sendMessage("openPage", { url: getOpenProviderSettingsAction(providerId).url, active: true })
}

function PopupButton({
  children,
  onClick,
  variant,
}: {
  children: ReactNode
  onClick: () => void
  variant: "primary" | "secondary"
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "h-7 shrink-0 cursor-pointer rounded-lg px-2.5 text-caption font-medium",
        FOCUS_RING_CLASS,
        variant === "primary"
          ? "bg-[var(--rf-glass-foreground)] text-[var(--rf-glass-fill-solid)]"
          : "border border-[var(--rf-glass-line-strong)] text-[var(--rf-glass-foreground)] hover:bg-[var(--rf-glass-control-fill)]",
      )}
    >
      {children}
    </button>
  )
}

function LoadingRow({ isThinking }: { isThinking: boolean }) {
  return (
    <div className="flex items-center gap-2 text-body text-[var(--rf-glass-foreground-muted)]">
      <span
        aria-hidden
        className="size-3 shrink-0 animate-spin rounded-full border-[1.5px] border-white/25 border-t-white [animation-duration:0.8s] motion-reduce:animate-none"
      />
      <span>
        {isThinking ? i18n.t("selectionPopup.thinking") : i18n.t("selectionPopup.translating")}
      </span>
    </div>
  )
}

/** The translation area: 15/1.6 white, never auto-scrolled, 300px of inner scroll. */
function TranslatedText({ text, streaming }: { text: string; streaming: boolean }) {
  return (
    <p
      dir="auto"
      className={cn(
        "max-h-[300px] overflow-y-auto text-heading leading-[1.6] font-normal whitespace-pre-wrap",
        "[scrollbar-width:thin] [scrollbar-color:oklch(1_0_0/25%)_transparent]",
        TEXT_DIRECTION_CLASS,
      )}
    >
      {text}
      {streaming && (
        <span
          aria-hidden
          className="ml-0.5 inline-block h-[15px] w-0.5 animate-selection-caret bg-[var(--rf-glass-foreground-muted)] align-text-bottom motion-reduce:animate-none"
        />
      )}
    </p>
  )
}

function ErrorBlock() {
  const { error } = useSelectionPopup()
  if (!error) {
    return null
  }

  return (
    <div role="alert" className="mt-2">
      <div className="flex items-center gap-1.5">
        <IconAlertCircle aria-hidden className="size-3.5 shrink-0 text-[var(--rf-glass-danger)]" />
        <span className="text-body font-medium">{error.title}</span>
      </div>
      <p
        dir="auto"
        className="mt-1 max-h-[108px] [scrollbar-width:thin] [scrollbar-color:oklch(1_0_0/25%)_transparent] overflow-y-auto text-caption text-[var(--rf-glass-foreground-dim)]"
      >
        {error.description}
      </p>
    </div>
  )
}

function ProviderErrorBlock() {
  const { providerError } = useSelectionPopup()
  if (!providerError) {
    return null
  }

  const detail = getSelectionPopupProviderErrorDetail(providerError)
  return (
    <div role="alert" className="mt-2">
      <div className="flex items-center gap-1.5">
        <IconAlertCircle aria-hidden className="size-3.5 shrink-0 text-[var(--rf-glass-danger)]" />
        <span className="text-body font-medium">{detail.title}</span>
      </div>
      <p
        dir="auto"
        className="mt-1 max-h-[108px] [scrollbar-width:thin] [scrollbar-color:oklch(1_0_0/25%)_transparent] overflow-y-auto text-caption text-[var(--rf-glass-foreground-dim)]"
      >
        {detail.description}
      </p>
    </div>
  )
}

/**
 * The translate card: the selection, then whichever of loading / streaming /
 * success / error / unconfigured the request is in. It is placed by the
 * toolbar, at the trigger's anchor, and has no chrome of its own — Esc, an
 * outside press and a new selection all close it.
 */
export function SelectionPopupCard() {
  const {
    status,
    openedBy,
    sourceText,
    translatedText,
    isThinking,
    error,
    providerId,
    retry,
    closeCard,
  } = useSelectionPopup()
  const cardRef = useRef<HTMLDivElement>(null)

  // A keyboard open moves the focus into the card; a pointer open leaves it on
  // the page, with the selection still highlighted. No focus trap: Tab leaves.
  useLayoutEffect(() => {
    if (openedBy === "keyboard") {
      cardRef.current?.focus()
    }
  }, [openedBy])

  const handleOpenSettings = () => {
    openProviderSettings(providerId)
    closeCard()
  }

  const showActions = status === "success" || status === "error"
  const showProviderAction = status === "no-provider"

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-label={i18n.t("selectionPopup.cardLabel")}
      tabIndex={-1}
      className={cn(
        "w-[min(360px,calc(100vw-16px))] animate-in p-3 duration-[120ms] ease-out fade-in-0 outline-none zoom-in-98",
        SURFACE_CLASS,
      )}
    >
      <p
        dir="auto"
        className={cn(
          "line-clamp-2 text-body whitespace-pre-wrap text-[var(--rf-glass-foreground-dim)]",
          TEXT_DIRECTION_CLASS,
        )}
      >
        {sourceText}
      </p>

      <div className="mt-2" aria-live="polite" aria-busy={status === "loading"}>
        {status === "loading" && <LoadingRow isThinking={isThinking} />}
        {(status === "streaming" || status === "success") && translatedText && (
          <TranslatedText text={translatedText} streaming={status === "streaming"} />
        )}
      </div>

      {status === "error" && <ErrorBlock />}
      {status === "no-provider" && <ProviderErrorBlock />}

      {showActions && (
        <div className="mt-2 flex h-7 items-center justify-end gap-2">
          {status === "error" && error?.action && (
            <PopupButton variant="secondary" onClick={handleOpenSettings}>
              {error.action.label}
            </PopupButton>
          )}
          {status === "error" && (
            <PopupButton variant="primary" onClick={retry}>
              {i18n.t("selectionPopup.retry")}
            </PopupButton>
          )}
          {status === "success" && <SelectionCopyButton text={translatedText} />}
        </div>
      )}

      {showProviderAction && (
        <div className="mt-2 flex h-7 items-center justify-end">
          <PopupButton variant="primary" onClick={handleOpenSettings}>
            {i18n.t("selectionPopup.openSettings")}
          </PopupButton>
        </div>
      )}
    </div>
  )
}
