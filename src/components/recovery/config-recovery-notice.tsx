import { kebabCase } from "case-anything"
import { saveAs } from "file-saver"
import { useEffect, useState } from "react"
import { storage } from "#imports"
import {
  clearConfigRecoveryNotice,
  CONFIG_RECOVERY_NOTICE_KEY,
  readConfigRecoveryNotice,
  readConfigRecoverySource,
  type ConfigRecoveryNotice as ConfigRecoveryNoticeData,
} from "@/utils/config/recovery"
import { APP_NAME } from "@/utils/constants/app"
import { i18n } from "@/utils/i18n"
import { createLogger } from "@/utils/logging/logger"

const log = createLogger("config/recovery-notice")

/**
 * Says, where the reader will see it, that some settings could not be read.
 *
 * Recovery never silently replaces the stored document: either the original is
 * still on disk untouched, or a writer preserved it under `config.backup.<ts>`
 * before replacing it. Both cases end here, with the reader told and a download
 * of the original one click away.
 */
export function ConfigRecoveryNotice() {
  const [notice, setNotice] = useState<ConfigRecoveryNoticeData | null>(null)
  const [isDownloading, setIsDownloading] = useState(false)

  useEffect(() => {
    let active = true
    let latestRead = 0
    // Read through the normalized reader rather than using the raw watched
    // value: it validates the shape and turns an absent notice into null. The
    // raw `storage.watch` is the point — unlike `storageAdapter.watch`, it
    // reports removals, so a dismissed notice disappears here too.
    const refresh = () => {
      const read = ++latestRead
      void readConfigRecoveryNotice()
        .then((value) => {
          // Only the newest read wins: the first read must not put an older
          // notice back after a change notification has already updated it.
          if (active && read === latestRead) setNotice(value)
        })
        .catch(() => {
          // The notice is informational; failing to load it must not break the page.
        })
    }
    refresh()
    const unwatch = storage.watch<unknown>(`local:${CONFIG_RECOVERY_NOTICE_KEY}`, refresh)
    return () => {
      active = false
      unwatch()
    }
  }, [])

  if (!notice) {
    return null
  }

  const handleDownload = async () => {
    setIsDownloading(true)
    try {
      const source = await readConfigRecoverySource(notice)
      if (source === null || source === undefined) return
      const json = JSON.stringify(source, null, 2)
      saveAs(
        new Blob([json], { type: "application/json" }),
        `${kebabCase(APP_NAME)}-settings-before-recovery.json`,
      )
    } catch (error) {
      log.error("Failed to download the pre-recovery settings", { error })
    } finally {
      setIsDownloading(false)
    }
  }

  const handleDismiss = async () => {
    // The stored notice is the source of truth: clearing it makes the watch
    // above hide this panel, so a failed clear keeps it visible.
    try {
      await clearConfigRecoveryNotice()
    } catch {
      // It stays on disk and will be shown again; better than hiding it silently.
    }
  }

  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-body"
    >
      <p className="font-medium">{i18n.t("configRecovery.title")}</p>
      <p className="text-caption text-muted-foreground">
        {notice.backupKey
          ? i18n.t("configRecovery.descriptionBackedUp")
          : i18n.t("configRecovery.descriptionPreserved")}
      </p>
      {notice.resetSections.length > 0 && (
        <p className="text-caption text-muted-foreground">
          {i18n.t("configRecovery.resetSections", [String(notice.resetSections.length)])}
        </p>
      )}
      {notice.droppedProviderRows > 0 && (
        <p className="text-caption text-muted-foreground">
          {i18n.t("configRecovery.droppedProviderRows", [String(notice.droppedProviderRows)])}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded border px-2 py-1 text-caption hover:bg-muted/70 disabled:opacity-50"
          disabled={isDownloading}
          onClick={() => void handleDownload()}
        >
          {i18n.t("configRecovery.download")}
        </button>
        <button
          type="button"
          className="rounded border px-2 py-1 text-caption text-muted-foreground hover:bg-muted/70"
          onClick={() => void handleDismiss()}
        >
          {i18n.t("configRecovery.dismiss")}
        </button>
      </div>
    </div>
  )
}
