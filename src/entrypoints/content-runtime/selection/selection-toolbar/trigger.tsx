import { RiTranslate } from "@remixicon/react"
import { i18n } from "@/utils/i18n"
import { cn } from "@/utils/styles/utils"
import { useSelectionPopup } from "./provider"

/**
 * The 32px "translate" trigger that appears at the selection's end. Clicking
 * it opens the card on the same anchor; it never takes the focus or clears the
 * selection.
 */
export function SelectionPopupTrigger() {
  const { prepareToolbarOpen } = useSelectionPopup()

  return (
    <button
      type="button"
      aria-label={i18n.t("selectionPopup.triggerLabel")}
      onClick={(event) => {
        event.currentTarget.blur()
        prepareToolbarOpen()
      }}
      className={cn(
        "flex h-8 animate-in cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3",
        "border border-[var(--rf-glass-line-strong)] bg-[var(--rf-glass-fill-solid)] text-[var(--rf-glass-foreground)]",
        "text-body font-medium shadow-[var(--rf-glass-highlight),0_12px_32px_-12px_oklch(0_0_0/55%)]",
        "duration-100 ease-out fade-in-0 zoom-in-98",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60",
      )}
    >
      <RiTranslate aria-hidden className="size-3.5" />
      <span>{i18n.t("selectionPopup.translate")}</span>
    </button>
  )
}
