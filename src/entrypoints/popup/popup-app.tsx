import type { Config } from "@/types/config/config"
import type { LLMProviderConfig } from "@/types/config/provider"
import { useAtom, useAtomValue } from "jotai"
import * as React from "react"
import { browser } from "#imports"
import { ConfigRecoveryNotice } from "@/components/recovery/config-recovery-notice"
import { toastManager } from "@/components/ui/base-ui/toast"
import { configAtom, writeConfigAtom } from "@/utils/atoms/config"
import { i18n } from "@/utils/i18n"

const t = i18n.t as unknown as (key: string) => string
import { sendMessage } from "@/utils/message"

type TestState = { status: "idle" | "testing" | "ok" | "failed"; message?: string }

/**
 * The popup: the three steps that make the extension work on a fresh install —
 * where the endpoint is, the key for it, and which model to ask — plus the one
 * switch a reader uses every day, translating the page in front of them.
 *
 * There is no account, no plan and no Read Frog server: the key is stored in
 * this browser's extension storage and sent only to the endpoint above it.
 */
export function PopupApp() {
  const config = useAtomValue(configAtom)
  const [, writeConfig] = useAtom(writeConfigAtom)
  const [test, setTest] = React.useState<TestState>({ status: "idle" })

  const provider = config.providersConfig[0]
  if (!provider) {
    return (
      <div className="flex w-80 flex-col gap-3 p-4">
        <p className="text-body">{t("popupSetup.noProvider")}</p>
        <button
          type="button"
          className="rounded-lg bg-primary px-3 py-2 text-body font-medium text-primary-foreground"
          onClick={() => void sendMessage("openOptionsPage", {})}
        >
          {t("popupSetup.openSettings")}
        </button>
      </div>
    )
  }

  const replaceProvider = (next: LLMProviderConfig) =>
    void writeConfig((current) => ({
      providersConfig: current.providersConfig.map((existing) =>
        existing.id === next.id ? next : existing,
      ),
    })).catch(() => {
      // The write was rolled back; say so rather than letting the field snap back.
      toastManager.add({
        type: "error",
        title: t("optionsPage.saveFailed"),
        description: t("optionsPage.saveFailedHint"),
      })
    })

  const configured = !!provider.baseURL && !!provider.model

  const runTest = async () => {
    setTest({ status: "testing" })
    try {
      const response = await sendMessage("backgroundGenerateText", {
        providerRef: { kind: "local", config: provider },
        instructions: "Reply with the single word: ok",
        prompt: "ping",
        maxRetries: 0,
      })
      setTest(
        response.text.trim()
          ? { status: "ok" }
          : { status: "failed", message: t("popupSetup.testEmpty") },
      )
    } catch (error) {
      setTest({
        status: "failed",
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return (
    <div className="flex w-80 flex-col gap-4 p-4">
      <ConfigRecoveryNotice />
      <header className="flex items-center justify-between">
        <h1 className="text-body font-medium">{t("popupSetup.title")}</h1>
        <button
          type="button"
          className="text-caption text-muted-foreground underline"
          onClick={() => void sendMessage("openOptionsPage", {})}
        >
          {t("popupSetup.settings")}
        </button>
      </header>

      <ol className="flex flex-col gap-3">
        <Step index={1} title={t("popupSetup.stepEndpoint")} done={!!provider.baseURL}>
          <input
            className="w-full rounded-lg border bg-background px-2 py-1 text-body"
            value={provider.baseURL ?? ""}
            placeholder="https://api.deepseek.com/v1"
            onChange={(event) => replaceProvider({ ...provider, baseURL: event.target.value })}
          />
        </Step>

        <Step index={2} title={t("popupSetup.stepKey")} done={!!provider.apiKey}>
          <input
            className="w-full rounded-lg border bg-background px-2 py-1 text-body"
            type="password"
            autoComplete="off"
            value={provider.apiKey ?? ""}
            placeholder="sk-…"
            onChange={(event) => replaceProvider({ ...provider, apiKey: event.target.value })}
          />
          <p className="text-caption text-muted-foreground">{t("popupSetup.keyHint")}</p>
        </Step>

        <Step index={3} title={t("popupSetup.stepModel")} done={configured}>
          <input
            className="w-full rounded-lg border bg-background px-2 py-1 text-body"
            value={
              provider.model.isCustomModel
                ? (provider.model.customModel ?? "")
                : provider.model.model
            }
            placeholder="deepseek-chat"
            onChange={(event) =>
              replaceProvider({
                ...provider,
                model: { ...provider.model, isCustomModel: true, customModel: event.target.value },
              })
            }
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="rounded-lg border px-2 py-1 text-caption"
              disabled={!configured || test.status === "testing"}
              onClick={() => void runTest()}
            >
              {test.status === "testing" ? t("popupSetup.testing") : t("popupSetup.test")}
            </button>
            {test.status === "ok" && (
              <span className="text-caption text-emerald-600">{t("popupSetup.testOk")}</span>
            )}
            {test.status === "failed" && (
              <span
                className="max-w-52 truncate text-caption text-destructive"
                title={test.message}
              >
                {test.message ?? t("popupSetup.testFailed")}
              </span>
            )}
          </div>
        </Step>
      </ol>

      <button
        type="button"
        className="rounded-lg bg-primary px-3 py-2 text-body font-medium text-primary-foreground disabled:opacity-50"
        disabled={!configured}
        onClick={() => {
          void sendMessage("openPage", { url: browser.runtime.getURL("/options.html") })
        }}
      >
        {t("popupSetup.openSettings")}
      </button>
    </div>
  )
}

function Step({
  index,
  title,
  done,
  children,
}: {
  index: number
  title: string
  done: boolean
  children: React.ReactNode
}) {
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2 text-caption font-medium">
        <span
          className={
            done
              ? "flex size-4 items-center justify-center rounded-full bg-emerald-600 text-caption text-white"
              : "flex size-4 items-center justify-center rounded-full bg-muted text-caption"
          }
        >
          {done ? "✓" : index}
        </span>
        {title}
      </div>
      {children}
    </li>
  )
}

export type { Config }
