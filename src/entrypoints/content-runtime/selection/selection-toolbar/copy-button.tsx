import { IconCheck, IconCopy } from "@tabler/icons-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { i18n } from "@/utils/i18n"

/** How long the checkmark stays after a copy, per the spec (1.2s). */
const COPY_FEEDBACK_MS = 1200

export function SelectionCopyButton({ text }: { text: string | undefined }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  const handleCopy = useCallback(() => {
    if (!text) return

    void navigator.clipboard.writeText(text)
    setCopied(true)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopied(false), COPY_FEEDBACK_MS)
  }, [text])

  return (
    <button
      type="button"
      aria-label={copied ? i18n.t("selectionPopup.copied") : i18n.t("selectionPopup.copy")}
      onClick={handleCopy}
      className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--rf-glass-foreground-muted)] transition-colors hover:bg-[var(--rf-glass-control-fill)] hover:text-[var(--rf-glass-foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60"
    >
      {copied ? <IconCheck className="size-3.5" /> : <IconCopy className="size-3.5" />}
    </button>
  )
}
