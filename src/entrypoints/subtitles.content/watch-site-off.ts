import type { Config } from "@/types/config/config"
import { storage } from "#imports"
import { configSchema } from "@/types/config/config"
import { CONFIG_STORAGE_KEY } from "@/utils/constants/config"
import { isSubtitlesOffOnHost } from "@/utils/subtitles/platform-host"
import { subtitlesOffOnHostAtom, subtitlesStore, subtitlesVisibleAtom } from "./atoms"

/**
 * Applies "off" for this site as the options page writes it: the button goes at
 * once, and "restore auto" brings it back, with no reload. The stored config is
 * the only source, so a change made in another tab reaches an open player.
 */
export function applyStoredSiteMode(next: unknown, hostname: string): void {
  const parsed = configSchema.safeParse(next)
  if (!parsed.success) return

  const off = isSubtitlesOffOnHost(parsed.data.videoSubtitles, hostname)
  if (off === subtitlesStore.get(subtitlesOffOnHostAtom)) return

  subtitlesStore.set(subtitlesOffOnHostAtom, off)
  if (off) subtitlesStore.set(subtitlesVisibleAtom, false)
}

export function watchSiteOffOnHost(hostname: string): () => void {
  return storage.watch<Config>(`local:${CONFIG_STORAGE_KEY}`, (next) => {
    applyStoredSiteMode(next, hostname)
  })
}
