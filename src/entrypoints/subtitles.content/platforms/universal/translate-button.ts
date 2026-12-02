import type { SubtitlesProvidersAdapter } from "../../adapter/subtitles-providers-adapter"
import { DEFAULT_SUBTITLES_UI_Z_INDEX } from "@/utils/constants/subtitles"
import { removeReactShadowHost } from "@/utils/react-shadow-host/create-shadow-host"
import { subtitlesOffOnHostAtom, subtitlesStore } from "../../atoms"
import { renderSubtitlesTranslateButton } from "../../renderer/render-translate-button"

// A page that is no platform's has no controls row to join, so the button floats over the
// video's top right corner. The dark pill keeps the logo readable on any frame.
const BUTTON_HOST_STYLE = {
  position: "absolute",
  top: "12px",
  right: "12px",
  width: "48px",
  height: "40px",
  borderRadius: "9999px",
  background: "rgba(0, 0, 0, 0.45)",
  backdropFilter: "blur(4px)",
  zIndex: String(DEFAULT_SUBTITLES_UI_Z_INDEX + 1),
} as const

let mountedButton: HTMLElement | null = null
let unwatchOffOnHost: (() => void) | null = null

// The button's own component returns nothing when the site is off, but this host
// carries the dark pill, so it has to go too — and come back with "restore auto".
function followOffOnHost(host: HTMLElement): void {
  const apply = (off: boolean) => {
    host.style.display = off ? "none" : "inline-flex"
  }
  apply(subtitlesStore.get(subtitlesOffOnHostAtom))
  unwatchOffOnHost = subtitlesStore.sub(subtitlesOffOnHostAtom, () => {
    apply(subtitlesStore.get(subtitlesOffOnHostAtom))
  })
}

export function mountUniversalTranslateButton(
  adapter: SubtitlesProvidersAdapter,
  container: HTMLElement,
): void {
  if (mountedButton?.parentElement === container) return

  removeUniversalTranslateButton()
  const host = renderSubtitlesTranslateButton({ adapter })
  Object.assign(host.style, BUTTON_HOST_STYLE)
  container.append(host)
  mountedButton = host
  followOffOnHost(host)
}

export function removeUniversalTranslateButton(): void {
  unwatchOffOnHost?.()
  unwatchOffOnHost = null
  if (mountedButton) {
    removeReactShadowHost(mountedButton)
    mountedButton = null
  }
}
