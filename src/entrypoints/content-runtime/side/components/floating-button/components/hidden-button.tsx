import type { FloatingButtonSide } from "@/types/config/floating-button"
import { cn } from "@/utils/styles/utils"
import { FloatingButtonTooltip } from "./floating-button-tooltip"

export default function HiddenButton({
  icon,
  label,
  onClick,
  children,
  className,
  side = "right",
  expanded = false,
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  children?: React.ReactNode
  className?: string
  side?: FloatingButtonSide
  expanded?: boolean
}) {
  return (
    <FloatingButtonTooltip
      content={label}
      side={side}
      render={
        <button
          type="button"
          aria-label={label}
          className={cn(
            "cursor-pointer rounded-full border border-[var(--rf-glass-line)] bg-[var(--rf-glass-fill-solid)] p-2 text-[var(--rf-glass-foreground-muted)] shadow-[var(--rf-glass-highlight),0_12px_32px_-12px_oklch(0_0_0/55%)] transition-transform duration-300 hover:bg-[var(--rf-glass-control-fill)] hover:text-[var(--rf-glass-foreground)]",
            side === "right" ? "mr-2" : "ml-2",
            expanded ? "translate-x-0" : side === "right" ? "translate-x-12" : "-translate-x-12",
            className,
          )}
          onClick={onClick}
        />
      }
    >
      {icon}
      {children}
    </FloatingButtonTooltip>
  )
}
