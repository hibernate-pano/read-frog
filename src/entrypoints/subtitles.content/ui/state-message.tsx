import type { SubtitlesState } from "@/utils/subtitles/types"
import { Button } from "@/components/ui/base-ui/button"
import { STATE_MESSAGE_CLASS } from "@/utils/constants/subtitles"
import { i18n } from "@/utils/i18n"

const STATE_CONFIG: Record<
  Exclude<SubtitlesState, "idle">,
  { color: string; getText: () => string }
> = {
  loading: {
    color: "oklch(70% 0.19 250)",
    getText: () => i18n.t("subtitles.state.loading"),
  },
  error: {
    color: "oklch(63% 0.24 25)",
    getText: () => i18n.t("subtitles.state.error"),
  },
}

interface StateMessageProps {
  state?: Exclude<SubtitlesState, "idle">
  message?: string
  retry?: () => void
}

export function StateMessage({ state, message, retry }: StateMessageProps) {
  if (!state) return null

  const { color, getText } = STATE_CONFIG[state]

  const text = state === "error" ? message : (message ?? getText())

  if (!text) return null

  return (
    // One line that ends at the player's right edge, as far from it as from the left: a
    // provider's error can be longer than the player is wide. The whole text is the tooltip.
    <div
      className={`${STATE_MESSAGE_CLASS} pointer-events-auto absolute bottom-18 left-4 max-w-[calc(100%-2rem)]`}
      style={{
        fontFamily:
          'Roboto, "Arial Unicode Ms", Arial, Helvetica, Verdana, "PT Sans Caption", sans-serif',
      }}
    >
      <div
        className="flex items-center justify-center gap-2 rounded-[var(--rf-glass-radius-box)] border border-[var(--rf-glass-line)] bg-[var(--rf-glass-fill)] px-3 py-2 text-body font-medium whitespace-nowrap shadow-[var(--rf-glass-highlight),0_12px_32px_-12px_oklch(0_0_0/55%)] backdrop-blur-[var(--rf-glass-blur)] backdrop-saturate-[var(--rf-glass-saturate)]"
        style={{ color }}
        title={text}
      >
        {/* AI subtitles can take minutes; a static label reads as stuck. The box is
            always dark over the video, so the sweep brightens toward white. */}
        <span className={state === "loading" ? "shimmer truncate shimmer-color-white" : "truncate"}>
          {text}
        </span>
        {retry && (
          <Button type="button" variant="accent" size="xs" className="shrink-0" onClick={retry}>
            {i18n.t("subtitles.state.retry")}
          </Button>
        )}
      </div>
    </div>
  )
}
