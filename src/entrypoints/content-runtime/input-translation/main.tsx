import type { ContentScriptContext } from "#imports"
import { Provider as JotaiProvider } from "jotai"
import ReactDOM from "react-dom/client"
import { getLocalConfig } from "@/utils/config/storage"
import { initI18n } from "@/utils/i18n"
import {
  clearEffectiveSiteControlUrl,
  getEffectiveSiteControlUrl,
  isSiteEnabled,
} from "@/utils/site-control"
import { useInputTranslation } from "./use-input-translation"

declare global {
  interface Window {
    __READ_FROG_INPUT_TRANSLATION_INJECTED__?: boolean
  }
}

function InputTranslation() {
  useInputTranslation()
  return null
}

// Input translation. Its own part, not the selection toolbar's: it listens on
// the document for the triple-space key, whichever UI is on screen.
//
// It renders no UI of its own, so it mounts a detached React root instead of a
// shadow host: the hook reads config through jotai and raises its failure
// toast on the content runtime's shared toastManager. The selection UI renders
// that toast in this content runtime's one corner surface (see
// content-runtime/selection/app.tsx); every frame that runs this part runs the
// selection part too.
export async function runInputTranslationContent(ctx: ContentScriptContext) {
  // Prevent double injection (manifest-based + programmatic injection)
  if (window.__READ_FROG_INPUT_TRANSLATION_INJECTED__) return
  window.__READ_FROG_INPUT_TRANSLATION_INJECTED__ = true

  ctx.onInvalidated(() => {
    window.__READ_FROG_INPUT_TRANSLATION_INJECTED__ = false
    clearEffectiveSiteControlUrl()
  })

  // Site control, as the toolbar part checks it: a site the reader switched the
  // extension off for gets no listener.
  const config = await getLocalConfig()
  const siteControlUrl = getEffectiveSiteControlUrl(window.location.href)
  if (!isSiteEnabled(siteControlUrl, config)) {
    window.__READ_FROG_INPUT_TRANSLATION_INJECTED__ = false
    clearEffectiveSiteControlUrl()
    return
  }

  await initI18n(config?.uiLanguage)

  const root = ReactDOM.createRoot(document.createElement("div"))
  root.render(
    <JotaiProvider>
      <InputTranslation />
    </JotaiProvider>,
  )
  ctx.onInvalidated(() => root.unmount())
}
