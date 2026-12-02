import { useAtomValue, useSetAtom } from "jotai"
import logo from "@/assets/icons/read-frog.png"
import { TRANSLATE_BUTTON_CLASS } from "@/utils/constants/subtitles"
import { cn } from "@/utils/styles/utils"
import {
  subtitlesOffOnHostAtom,
  subtitlesSettingsPanelOpenAtom,
  subtitlesSettingsPanelViewAtom,
  subtitlesStore,
  subtitlesTranslateButtonAtom,
  subtitlesVisibleAtom,
} from "../atoms"
import { ROOT_VIEW } from "./subtitles-settings-panel/views"

// The menu opens over whichever button is mounted now; platforms remount it as their controls return.
function registerButton(button: HTMLButtonElement) {
  subtitlesStore.set(subtitlesTranslateButtonAtom, button)
  return () =>
    subtitlesStore.set(subtitlesTranslateButtonAtom, (current) =>
      current === button ? null : current,
    )
}

export function SubtitlesTranslateButton() {
  const isVisible = useAtomValue(subtitlesVisibleAtom, { store: subtitlesStore })
  const isOffOnHost = useAtomValue(subtitlesOffOnHostAtom, { store: subtitlesStore })
  const panelOpen = useAtomValue(subtitlesSettingsPanelOpenAtom, { store: subtitlesStore })
  const setPanelOpen = useSetAtom(subtitlesSettingsPanelOpenAtom, { store: subtitlesStore })
  const setPanelView = useSetAtom(subtitlesSettingsPanelViewAtom, { store: subtitlesStore })

  // Off for this site: the options page took the button away. A panel already open
  // stays mounted, so its "restore auto" action is still reachable.
  if (isOffOnHost) return null

  return (
    <button
      ref={registerButton}
      type="button"
      aria-label="Subtitle Translation Panel"
      aria-pressed={panelOpen}
      onClick={() => {
        setPanelView(ROOT_VIEW)
        setPanelOpen((prev) => !prev)
      }}
      className={cn(
        `${TRANSLATE_BUTTON_CLASS} relative m-0 flex h-full w-12 cursor-pointer items-center justify-center rounded-[var(--rf-glass-radius-pill)] border border-[var(--rf-glass-line)] p-0 shadow-[var(--rf-glass-highlight)] backdrop-blur-[var(--rf-glass-blur)] backdrop-saturate-[var(--rf-glass-saturate)] transition-all duration-200`,
        panelOpen ? "bg-[var(--rf-glass-control-fill)]" : "bg-[var(--rf-glass-fill)]",
      )}
    >
      <img
        src={logo}
        alt="Subtitle Toggle"
        className={cn(
          "block h-8 w-8 object-contain transition-all duration-200",
          isVisible ? "opacity-100 saturate-110" : "opacity-75 saturate-90",
          panelOpen && "scale-[1.02]",
        )}
      />
      <div
        className={cn(
          "absolute right-0 bottom-1 min-w-7 rounded-[var(--rf-glass-radius-pill)] px-1 py-1 text-center text-caption tracking-[0.08em] transition-colors duration-200",
          isVisible
            ? "bg-[var(--rf-lemon-450)] text-[#201a06]"
            : "bg-[var(--rf-glass-control-fill)] text-[var(--rf-glass-foreground-dim)]",
        )}
      >
        {isVisible ? "ON" : "OFF"}
      </div>
    </button>
  )
}
