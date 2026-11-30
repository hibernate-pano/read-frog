import type { SubtitlesProviderResolution } from "@/utils/subtitles/processor/translator"
import { i18n } from "@/utils/i18n"

/**
 * What the reader is told when subtitles cannot start at all.
 *
 * A missing key gets the page path's own words — same blocker, same fix, same
 * place to fix it. The other two are subtitle-specific: no provider is chosen
 * for subtitles, or the chosen one cannot be prompted for text.
 */
export function providerUnavailableMessage(
  status: Exclude<SubtitlesProviderResolution["status"], "ok">,
): string {
  if (status === "missingApiKey") {
    return i18n.t("noAPIKeyConfig.warning")
  }
  return status === "none"
    ? i18n.t("translation.noProviderConfigured")
    : i18n.t("subtitles.providerNotPromptable")
}
