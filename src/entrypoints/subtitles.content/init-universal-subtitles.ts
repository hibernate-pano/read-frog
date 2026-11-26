import type { ContentScriptContext } from "#imports"
import { getSubtitlesPlatformForHostname } from "@/utils/subtitles/platform-host"
import { bindSubtitlesToggleShortcut } from "./bind-subtitles-toggle-shortcut"
import { createUniversalSubtitlesAdapter } from "./platforms/universal"
import { getUniversalConfig, stampTrackPlayer } from "./platforms/universal/config"
import { findTrackVideo } from "./platforms/universal/detect"
import {
  mountUniversalTranslateButton,
  removeUniversalTranslateButton,
} from "./platforms/universal/translate-button"
import { mountSubtitlesSidebar, unmountSubtitlesSidebar } from "./renderer/mount-subtitles-sidebar"
import { mountSubtitlesUI, unmountSubtitlesUI } from "./renderer/mount-subtitles-ui"

/**
 * Subtitles on a page that is no named platform's, for a video that really carries an HTML5
 * <track>. The subtitles loader asks for this part on such a page (see
 * subtitles-loader.content.ts); a document whose track went away before the runtime loaded
 * mounts nothing.
 */
export function initUniversalSubtitles(ctx: ContentScriptContext) {
  if (getSubtitlesPlatformForHostname(window.location.hostname)) {
    return
  }

  const video = findTrackVideo(document)
  if (!video) {
    return
  }

  const container = stampTrackPlayer(video)
  const config = getUniversalConfig()
  const adapter = createUniversalSubtitlesAdapter(config)

  const start = async () => {
    await mountSubtitlesUI({ adapter, config })
    // A page that left the video, or a script the extension replaced, mounts nothing more.
    if (ctx.isInvalid || !container.isConnected) return

    mountUniversalTranslateButton(adapter, container)
    mountSubtitlesSidebar(adapter)
    void adapter.initialize()
    ctx.onInvalidated(await bindSubtitlesToggleShortcut(adapter))
  }
  void start()

  ctx.onInvalidated(() => {
    removeUniversalTranslateButton()
    unmountSubtitlesUI()
    unmountSubtitlesSidebar()
    adapter.destroy()
  })
}
