import type { InitializeConfigResult } from "@/utils/config/init"
import { initializeConfig } from "@/utils/config/init"

let configPromise: Promise<InitializeConfigResult> | null = null

// To avoid background script initialize config simultaneously and avoid race condition
export async function ensureInitializedConfig() {
  if (!configPromise) {
    configPromise = initializeConfig()
  }
  // The in-memory config, not a re-read: when the stored document could not be
  // read, initialization recovered the readable sections without writing them
  // back, and re-reading storage would hand back the unparsed document instead.
  return (await configPromise).config
}

/**
 * Whether the config was created from defaults in this run, rather than loaded from storage.
 * Shares the memoized initialization above, so it never triggers a second init.
 */
export async function isFreshInstalledConfig() {
  if (!configPromise) {
    configPromise = initializeConfig()
  }
  return (await configPromise).isFreshInstall
}
