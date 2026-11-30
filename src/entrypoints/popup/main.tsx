import "@/utils/zod-config"
import type { Config } from "@/types/config/config"
import type { ThemeMode } from "@/types/config/theme"
import { Provider as JotaiProvider } from "jotai"
import { useHydrateAtoms } from "jotai/utils"
import * as React from "react"
import { ThemeProvider } from "@/components/providers/theme-provider"
import { ToastProvider } from "@/components/ui/base-ui/toast"
import { configAtom } from "@/utils/atoms/config"
import { baseThemeModeAtom } from "@/utils/atoms/theme"
import { getLocalConfig } from "@/utils/config/storage"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { initI18n } from "@/utils/i18n"
import { LocaleBoundary } from "@/utils/i18n/locale-boundary"
import { setupExtensionPageLogging } from "@/utils/logging/setup"
import { renderPersistentReactRoot } from "@/utils/react-root"
import { getLocalThemeMode } from "@/utils/theme"
import { PopupApp } from "./popup-app"
import "@/assets/styles/theme.css"

setupExtensionPageLogging("popup")

function HydrateAtoms({
  initialValues,
  children,
}: {
  initialValues: [[typeof configAtom, Config], [typeof baseThemeModeAtom, ThemeMode]]
  children: React.ReactNode
}) {
  useHydrateAtoms(initialValues)
  return children
}

async function initApp() {
  const root = document.getElementById("root")!
  root.className = "antialiased bg-background text-foreground"

  // Same order as the options page: the interface language comes from config,
  // and the config read is already needed here, so no extra request is made.
  const [config, themeMode] = await Promise.all([getLocalConfig(), getLocalThemeMode()])
  await initI18n(config?.uiLanguage ?? "auto")

  renderPersistentReactRoot(
    root,
    <JotaiProvider>
      <HydrateAtoms
        initialValues={[
          [configAtom, config ?? DEFAULT_CONFIG],
          [baseThemeModeAtom, themeMode],
        ]}
      >
        <ThemeProvider>
          <ToastProvider>
            <LocaleBoundary>
              <PopupApp />
            </LocaleBoundary>
          </ToastProvider>
        </ThemeProvider>
      </HydrateAtoms>
    </JotaiProvider>,
  )
}

void initApp()
