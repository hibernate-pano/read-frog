import type { ContentScriptContext } from "#imports"
import type { Config } from "@/types/config/config"
import { storage } from "#imports"
import { configSchema } from "@/types/config/config"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import { detectPageLanguageLightweight } from "@/utils/content/page-language"
import { isFeatureOn } from "@/utils/features"
import { clearResidualRegistry } from "@/utils/host/translate/core/translation-residual-registry"
import { ensurePresetStyles } from "@/utils/host/translate/ui/style-injector"
import { createLogger } from "@/utils/logging/logger"
import { onMessage, sendMessage } from "@/utils/message"
import { clearEffectiveSiteControlUrl } from "@/utils/site-control"
import { areSamePageTranslationOrigin } from "@/utils/url"
import { bindTranslationHubShortcutKey } from "./bind-translation-hub-shortcut"
import { setupUrlChangeListener } from "./listen"
import { bindTranslationModeShortcutKey } from "./translation-control/bind-translation-mode-shortcut"
import { bindTranslationShortcutKey } from "./translation-control/bind-translation-shortcut"
import { registerNodeTranslationTriggers } from "./translation-control/node-translation"
import { PageTranslationManager } from "./translation-control/page-translation"

const log = createLogger("content-runtime/host/runtime")

export async function bootstrapHostContent(
  ctx: ContentScriptContext,
  initialConfig: Config | null,
) {
  ensurePresetStyles(document)

  // No toast surface of its own: the selection UI renders the content
  // runtime's toasts (see content-runtime/selection/app.tsx).
  const cleanupUrlListener = setupUrlChangeListener()

  const teardownNodeTranslation = registerNodeTranslationTriggers()

  const preloadConfig =
    initialConfig?.pageTranslation.page.preload ?? DEFAULT_CONFIG.pageTranslation.page.preload
  const manager = new PageTranslationManager({
    root: null,
    rootMargin: `${preloadConfig.margin}px`,
    threshold: preloadConfig.threshold,
  })

  const cleanupPageTranslationTriggers = manager.registerPageTranslationTriggers()

  // The tab-title switch applies to an already-translated page at once, and
  // switching page translation off in simple mode takes the translations off
  // the page. Only the top frame owns the title, so iframes skip parsing every
  // config write; they stop when the top frame's stop reaches them.
  const cleanupConfigWatch =
    window === window.top
      ? storage.watch<Config>(`local:${CONFIG_STORAGE_KEY}`, (config, previousConfig) => {
          const parsedConfig = configSchema.safeParse(config)
          const previousParsedConfig = configSchema.safeParse(previousConfig)
          if (parsedConfig.success) {
            // The residual registry answers "is this text OURS?" (#173). Its
            // answers hold only for the configuration that produced them: a
            // translation made for another target language, provider, or prompt
            // is not our output for the current one, so it is forgotten rather
            // than left to suppress a legitimate retranslation.
            if (
              previousParsedConfig.success &&
              (parsedConfig.data.language.targetCode !==
                previousParsedConfig.data.language.targetCode ||
                JSON.stringify(parsedConfig.data.providersConfig) !==
                  JSON.stringify(previousParsedConfig.data.providersConfig) ||
                JSON.stringify(parsedConfig.data.pageTranslation.customPromptsConfig) !==
                  JSON.stringify(previousParsedConfig.data.pageTranslation.customPromptsConfig))
            ) {
              clearResidualRegistry()
            }
            manager.setTitleTranslationEnabled(
              parsedConfig.data.pageTranslation.page.translateTitle,
            )
            // Not only while active: stop() also cancels a start still awaiting its
            // checks, which would translate the page once they pass. On an idle page
            // it does nothing.
            if (!isFeatureOn(parsedConfig.data, "pageTranslation")) {
              manager.stop()
            }
          }
        })
      : () => {}

  const cleanupTranslationShortcut = await bindTranslationShortcutKey(manager)

  const cleanupTranslationModeShortcut = await bindTranslationModeShortcutKey()

  const cleanupTranslationHubShortcut = await bindTranslationHubShortcutKey()

  const detectAndReportPageLanguage = async (url: string) => {
    const { detectedCodeOrUnd } = await detectPageLanguageLightweight()
    void sendMessage("reportDetectedPageLanguage", { url, detectedCodeOrUnd })
  }

  // For late-loading iframes: check if translation is already enabled for this tab
  let translationEnabled = false
  try {
    translationEnabled = await sendMessage("getEnablePageTranslationFromContentScript", undefined)
  } catch (error) {
    // Extension context may be invalidated during update, proceed without auto-start
    log.error("Failed to check translation state", { error })
  }
  if (translationEnabled) {
    void manager.start()
  }

  const handleUrlChange = async (from: string, to: string) => {
    if (from !== to) {
      log.debug("URL changed", { from, to })
      if (manager.isActive) {
        if (areSamePageTranslationOrigin(from, to)) {
          // Same-document route change: keep the session and wrappers
          // mounted — the MutationObserver walks the new route's DOM as the
          // router inserts it. Site CSS is swapped for the new path;
          // persistent DOM keeps its old walk decisions (accepted tradeoff,
          // see refreshSiteRuleCSS).
          //
          // The residual registry belongs to the route that produced it: a
          // string from the previous route must never be restored into the
          // new one (#171).
          clearResidualRegistry()
          await manager.refreshSiteRuleCSS()
        } else {
          manager.stop()
        }
      }
      // Only the top frame should detect and set language to avoid race conditions from iframes
      if (window === window.top) {
        await detectAndReportPageLanguage(to)
      }
    }
  }

  const handleExtensionUrlChange = (e: any) => {
    const { from, to } = e.detail
    void handleUrlChange(from, to)
  }
  window.addEventListener("extension:URLChange", handleExtensionUrlChange)

  // Listen for translation state changes from background
  const cleanupTranslationStateListener = onMessage("askManagerToTogglePageTranslation", (msg) => {
    const { enabled } = msg.data
    if (enabled === manager.isActive) return
    if (enabled) {
      void manager.start()
    } else {
      // Invariant: every sender of askManagerToTogglePageTranslation with
      // enabled=false is a user surface (popup button, floating button,
      // context menu) — the auto-translation path only ever sends
      // enabled=true — so a disable here is always user-initiated.
      manager.stop({ userInitiated: true })
    }
  })

  const cleanupFrameTranslationStateListener =
    window === window.top
      ? () => {}
      : onMessage("notifyTranslationStateChanged", (msg) => {
          const { enabled } = msg.data
          if (enabled === manager.isActive) return
          if (enabled) {
            void manager.start()
          } else {
            manager.stop()
          }
        })

  const cleanupDetectedLanguageRefreshListener =
    window === window.top
      ? onMessage("refreshDetectedPageLanguage", () => {
          void detectAndReportPageLanguage(window.location.href)
        })
      : () => {}

  ctx.onInvalidated(() => {
    cleanupUrlListener()
    teardownNodeTranslation()
    cleanupPageTranslationTriggers()
    cleanupConfigWatch()
    cleanupTranslationShortcut()
    cleanupTranslationModeShortcut()
    cleanupTranslationHubShortcut()
    cleanupTranslationStateListener()
    cleanupFrameTranslationStateListener()
    cleanupDetectedLanguageRefreshListener()
    window.removeEventListener("extension:URLChange", handleExtensionUrlChange)
    window.__READ_FROG_HOST_INJECTED__ = false
    clearEffectiveSiteControlUrl()
  })

  // Only the top frame should detect and set language to avoid race conditions from iframes
  if (window === window.top) {
    await detectAndReportPageLanguage(window.location.href)
  }
}
