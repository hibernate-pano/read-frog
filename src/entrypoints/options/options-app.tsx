import type { ProviderDeletionPlan } from "./provider-deletion"
import type { Config } from "@/types/config/config"
import type { LanguageDetectionMode } from "@/types/config/language-detection"
import type { LLMProviderConfig } from "@/types/config/provider"
import type { SubtitlesPlatform, SubtitlesPlatformMode } from "@/types/config/subtitles"
import type { FeatureKey } from "@/utils/constants/feature-providers"
import type { ProviderPreset } from "@/utils/constants/providers"
import { LANGUAGE_DISPLAY_NAMES, LANGUAGE_TAGS } from "@read-frog/definitions"
import { useAtom, useAtomValue } from "jotai"
import * as React from "react"
import { browser } from "#imports"
import { ConfigRecoveryNotice } from "@/components/recovery/config-recovery-notice"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/base-ui/alert-dialog"
import { Button } from "@/components/ui/base-ui/button"
import { toastManager } from "@/components/ui/base-ui/toast"
import { configAtom, writeConfigAtom } from "@/utils/atoms/config"
import { resolveLanguageDetectionConfigForModeChange } from "@/utils/config/helpers"
import { getFeatureLabelI18nKey } from "@/utils/constants/feature-providers"
import { buildProviderConfigFromPreset, PROVIDER_PRESETS } from "@/utils/constants/providers"
import { SUBTITLES_PLATFORM_NAMES } from "@/utils/constants/subtitles"
import { TRANSLATION_HUB_PAGE_PATH } from "@/utils/constants/translation-hub"
import { defaultGlossaryTargetLang } from "@/utils/glossary/target-language"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import {
  getRequestedProviderId,
  getRequestedSection,
  providerRowAnchorId,
  PROVIDER_CONFIG_SECTION_ID,
  shouldHighlightApiKey,
  TRANSLATION_SECTION_ID,
} from "@/utils/navigation"
import { fetchProviderModels } from "@/utils/providers/model-list"
import { formatShortcut } from "@/utils/shortcut"
import { cn } from "@/utils/styles/utils"
import { applyProviderDeletion, planProviderDeletion } from "./provider-deletion"

const t = i18n.t as unknown as (key: string, substitutions?: readonly (string | number)[]) => string

/** Every platform the subtitles config has a mode for, in the panel's order. */
const SUBTITLES_PLATFORMS = [
  "youtube",
  "xcom",
  "netflix",
  "bilibili",
  "udemy",
  "edx",
  "generic",
] as const satisfies readonly SubtitlesPlatform[]

/**
 * How long a text field may sit unchanged before its value is written.
 *
 * Long enough that typing a key or a URL is one save, short enough that a
 * reader who pauses sees the value stick.
 */
const TEXT_COMMIT_DELAY_MS = 400

/**
 * How long the API key field keeps the ring a route asked for.
 *
 * Long enough to find with the eye after the page scrolls, short enough that it
 * is gone before the reader starts typing.
 */
const API_KEY_HIGHLIGHT_DURATION_MS = 2500

/** The query a hash route carries, e.g. `?section=provider-config`. */
function readHashSearch(): string {
  const hash = window.location.hash
  return hash.includes("?") ? hash.slice(hash.indexOf("?")) : ""
}

/**
 * Keeps a text field's value local until the reader pauses, then writes it once.
 *
 * Every keystroke used to write the whole config, so a long key was dozens of
 * full-document saves queued one after another. A blur or an unmount flushes at
 * once: closing the page straight after typing must not lose the last word. A
 * value that changes from elsewhere (the write landing, a rollback, another
 * provider) replaces the draft, so the field never shows text the config does
 * not hold.
 */
function useDebouncedTextCommit(
  value: string,
  onCommit: (next: string) => void,
): { value: string; onChange: (next: string) => void; flush: () => void } {
  const [draft, setDraft] = React.useState(value)
  const draftRef = React.useRef(value)
  const committedRef = React.useRef(value)
  const commitRef = React.useRef(onCommit)
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  React.useEffect(() => {
    commitRef.current = onCommit
  }, [onCommit])

  React.useEffect(() => {
    if (value === committedRef.current) return
    committedRef.current = value
    draftRef.current = value
    setDraft(value)
  }, [value])

  const flush = React.useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const next = draftRef.current
    if (next === committedRef.current) return
    committedRef.current = next
    commitRef.current(next)
  }, [])

  const change = React.useCallback((next: string) => {
    draftRef.current = next
    setDraft(next)
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      const pending = draftRef.current
      if (pending === committedRef.current) return
      committedRef.current = pending
      commitRef.current(pending)
    }, TEXT_COMMIT_DELAY_MS)
  }, [])

  // Unmounting is the other way a field ends: a provider deleted while its key
  // was being typed still has to keep that key's last word.
  React.useEffect(() => flush, [flush])

  return { value: draft, onChange: change, flush }
}

/**
 * The settings page, in full: the four features' provider choice, the language
 * pair, how translations and subtitles look, and the glossary.
 *
 * Everything else the fork used to configure — prompts, batch tuning, sync,
 * accounts, diagnostics — is gone with the subsystems behind it. What is left
 * is what a reader actually changes, and every change is saved as it is made.
 */
export function OptionsApp() {
  const config = useAtomValue(configAtom)
  const [, writeConfig] = useAtom(writeConfigAtom)
  const siteControlPatterns =
    config.siteControl.mode === "blacklist"
      ? config.siteControl.blacklistPatterns
      : config.siteControl.whitelistPatterns

  // A write that fails has already been rolled back in `writeConfigAtom`, so the
  // control snaps back to the stored value. Say that out loud: otherwise the
  // change the reader just made simply disappears.
  const update = React.useCallback(
    (patch: (current: Config) => Partial<Config>) => {
      void writeConfig((current) => patch(current)).catch(() => {
        toastManager.add({
          type: "error",
          title: t("optionsPage.saveFailed"),
          description: t("optionsPage.saveFailedHint"),
        })
      })
    },
    [writeConfig],
  )

  // The settings page is one document with no router, so a hash route can only
  // name a section or a provider: bring that target into view once it has
  // rendered. A provider route wins over its `?section=provider-config`, since
  // the row is what the reader was sent to.
  const [routeRequest] = React.useState(() => {
    const search = readHashSearch()
    const providerId = getRequestedProviderId(search)
    return {
      providerId,
      highlightApiKeyProviderId:
        providerId !== null && shouldHighlightApiKey(search) ? providerId : null,
    }
  })

  React.useEffect(() => {
    if (routeRequest.providerId !== null) {
      document
        .getElementById(providerRowAnchorId(routeRequest.providerId))
        ?.scrollIntoView?.({ block: "center" })
      return
    }
    const section = getRequestedSection(readHashSearch())
    if (section === null) return
    document.getElementById(section)?.scrollIntoView?.({ block: "start" })
  }, [routeRequest])

  // Deletion is planned before the dialog opens so the reader can see which
  // features will move where, and refused outright when some feature would be
  // left with no provider that can run it.
  const [pendingDelete, setPendingDelete] = React.useState<{
    providerId: string
    providerName: string
    plan: ProviderDeletionPlan
  } | null>(null)

  const featureLabel = React.useCallback(
    (feature: FeatureKey | "languageDetection") =>
      feature === "languageDetection"
        ? t("optionsPage.providers.languageDetection")
        : t(getFeatureLabelI18nKey(feature)),
    [],
  )

  const providerNameOf = React.useCallback(
    (providerId: string) =>
      config.providersConfig.find((provider) => provider.id === providerId)?.name ?? providerId,
    [config.providersConfig],
  )

  const describeRebinds = React.useCallback(
    (plan: ProviderDeletionPlan) => [
      ...Object.entries(plan.featureRebinds).map(([feature, providerId]) =>
        t("optionsPage.providers.rebound", [
          featureLabel(feature as FeatureKey),
          providerNameOf(providerId),
        ]),
      ),
      ...(plan.languageDetectionRebind
        ? [
            t("optionsPage.providers.rebound", [
              featureLabel("languageDetection"),
              providerNameOf(plan.languageDetectionRebind),
            ]),
          ]
        : []),
    ],
    [featureLabel, providerNameOf],
  )

  const requestDelete = (provider: LLMProviderConfig) => {
    const plan = planProviderDeletion(provider.id, config)
    if (plan.blockedBy !== null) {
      toastManager.add({
        type: "error",
        title: t("optionsPage.providers.cannotDeleteMissing", [featureLabel(plan.blockedBy)]),
      })
      return
    }
    setPendingDelete({ providerId: provider.id, providerName: provider.name, plan })
  }

  const confirmDelete = () => {
    if (!pendingDelete) {
      return
    }
    const { providerId, providerName, plan } = pendingDelete
    setPendingDelete(null)
    void writeConfig((current) => applyProviderDeletion(current, providerId))
      .then(() => {
        const rebinds = describeRebinds(plan)
        toastManager.add({
          type: "success",
          title: t("optionsPage.providers.deleted", [providerName]),
          description: rebinds.length > 0 ? rebinds.join("\n") : undefined,
        })
      })
      .catch(() => {
        toastManager.add({
          type: "error",
          title: t("optionsPage.saveFailed"),
          description: t("optionsPage.saveFailedHint"),
        })
      })
  }

  // Presets are templates: they enter the config only here, on a click, never
  // through buildFreshDefaultConfig(). Ollama's loopback endpoint in particular
  // must never be a default (ADR-005).
  const addPreset = React.useCallback(
    (preset: ProviderPreset) => {
      update((current) => ({
        providersConfig: [
          ...current.providersConfig,
          buildProviderConfigFromPreset(preset, current.providersConfig),
        ],
      }))
    },
    [update],
  )

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 p-8">
      <ConfigRecoveryNotice />
      <header className="flex flex-col gap-1">
        <h1 className="text-title">{t("optionsPage.title")}</h1>
        <p className="text-body text-muted-foreground">{t("optionsPage.subtitle")}</p>
      </header>

      <Section title={t("optionsPage.interface.title")}>
        <Row label={t("optionsPage.interface.language")}>
          <Select
            value={config.uiLanguage}
            options={[
              { value: "auto", label: t("optionsPage.interface.auto") },
              { value: "en", label: t("optionsPage.interface.en") },
              { value: "zh-CN", label: t("optionsPage.interface.zhCN") },
            ]}
            onChange={(uiLanguage) =>
              update(() => ({ uiLanguage: uiLanguage as Config["uiLanguage"] }))
            }
          />
        </Row>
      </Section>

      <Section
        id={PROVIDER_CONFIG_SECTION_ID}
        title={t("optionsPage.providers.title")}
        hint={t("optionsPage.providers.hint")}
      >
        {config.providersConfig.map((provider, index) => (
          <ProviderRow
            key={provider.id}
            provider={provider}
            canDelete={config.providersConfig.length > 1}
            highlightApiKey={provider.id === routeRequest.highlightApiKeyProviderId}
            onDelete={() => requestDelete(provider)}
            onChange={(next) =>
              update((current) => ({
                providersConfig: current.providersConfig.map((existing, existingIndex) =>
                  existingIndex === index ? next : existing,
                ),
              }))
            }
          />
        ))}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="text-caption text-muted-foreground">
            {t("optionsPage.providers.addPreset")}
          </span>
          {PROVIDER_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="rounded border px-2 py-1 text-caption hover:bg-muted/70"
              onClick={() => addPreset(preset)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </Section>

      <Section id={TRANSLATION_SECTION_ID} title={t("optionsPage.translation.title")}>
        <Row label={t("optionsPage.translation.enabled")}>
          <Toggle
            checked={config.pageTranslation.enabled}
            onChange={(enabled) =>
              update((current) => ({
                pageTranslation: { ...current.pageTranslation, enabled },
              }))
            }
          />
        </Row>
        <Row label={t("optionsPage.translation.sourceLanguage")}>
          <LanguageSelect
            value={config.language.sourceCode}
            includeAuto
            onChange={(sourceCode) =>
              update(() => ({
                language: {
                  ...config.language,
                  sourceCode: sourceCode as Config["language"]["sourceCode"],
                },
              }))
            }
          />
        </Row>
        <Row label={t("optionsPage.translation.targetLanguage")}>
          <LanguageSelect
            value={config.language.targetCode}
            onChange={(targetCode) =>
              update(() => ({
                language: {
                  ...config.language,
                  targetCode: targetCode as Config["language"]["targetCode"],
                },
              }))
            }
          />
        </Row>
        <Row label={t("optionsPage.translation.level")}>
          <Select
            value={config.language.level}
            options={[
              { value: "beginner", label: t("optionsPage.translation.levelBeginner") },
              { value: "intermediate", label: t("optionsPage.translation.levelIntermediate") },
              { value: "advanced", label: t("optionsPage.translation.levelAdvanced") },
            ]}
            onChange={(level) =>
              update((current) => ({
                language: { ...current.language, level: level as Config["language"]["level"] },
              }))
            }
          />
        </Row>
        {/* Detection has two engines, not an on/off switch: the built-in one
            needs no provider, the model one does. Switching to the model without
            one that can run it would leave the setting claiming something it
            cannot do, so the change is refused and the hint says why. */}
        <Row label={t("optionsPage.translation.languageDetection")}>
          <Select
            value={config.languageDetection.mode}
            options={[
              { value: "basic", label: t("optionsPage.translation.languageDetectionBasic") },
              { value: "llm", label: t("optionsPage.translation.languageDetectionLlm") },
            ]}
            onChange={(mode) => {
              const patch = resolveLanguageDetectionConfigForModeChange(
                config.languageDetection,
                mode as LanguageDetectionMode,
                config.providersConfig,
              )
              if (patch) {
                update((current) => ({
                  languageDetection: { ...current.languageDetection, ...patch },
                }))
              }
            }}
          />
        </Row>
        {config.languageDetection.mode === "llm" &&
          !resolveLanguageDetectionConfigForModeChange(
            config.languageDetection,
            "llm",
            config.providersConfig,
          ) && (
            <p className="text-caption text-amber-600 dark:text-amber-400">
              {t("optionsPage.translation.languageDetectionNoProvider")}
            </p>
          )}
        {config.languageDetection.mode === "llm" && (
          <ProviderSetting
            label={t("optionsPage.translation.languageDetectionProvider")}
            providers={config.providersConfig}
            value={config.languageDetection.providerId ?? ""}
            onChange={(providerId) =>
              update((current) => ({
                languageDetection: { ...current.languageDetection, providerId },
              }))
            }
          />
        )}
        <Row label={t("optionsPage.translation.pageMode")}>
          <Select
            value={config.pageTranslation.mode}
            options={[
              { value: "bilingual", label: t("optionsPage.translation.modeBilingual") },
              { value: "translationOnly", label: t("optionsPage.translation.modeTranslationOnly") },
            ]}
            onChange={(mode) =>
              update(() => ({
                pageTranslation: {
                  ...config.pageTranslation,
                  mode: mode as Config["pageTranslation"]["mode"],
                },
              }))
            }
          />
        </Row>
        <ProviderSetting
          label={t("optionsPage.translation.provider")}
          providers={config.providersConfig}
          value={config.pageTranslation.providerId}
          onChange={(providerId) =>
            update((current) => ({ pageTranslation: { ...current.pageTranslation, providerId } }))
          }
        />
      </Section>

      <Section title={t("optionsPage.subtitles.title")}>
        <Row label={t("optionsPage.subtitles.enabled")}>
          <Toggle
            checked={config.videoSubtitles.enabled}
            onChange={(enabled) =>
              update(() => ({ videoSubtitles: { ...config.videoSubtitles, enabled } }))
            }
          />
        </Row>
        <Row label={t("optionsPage.subtitles.displayMode")}>
          <Select
            value={config.videoSubtitles.style.displayMode}
            options={[
              { value: "bilingual", label: t("optionsPage.translation.modeBilingual") },
              { value: "translationOnly", label: t("optionsPage.translation.modeTranslationOnly") },
              { value: "originalOnly", label: t("optionsPage.subtitles.modeOriginalOnly") },
            ]}
            onChange={(displayMode) =>
              update(() => ({
                videoSubtitles: {
                  ...config.videoSubtitles,
                  style: {
                    ...config.videoSubtitles.style,
                    displayMode: displayMode as Config["videoSubtitles"]["style"]["displayMode"],
                  },
                },
              }))
            }
          />
        </Row>
        <ProviderSetting
          label={t("optionsPage.subtitles.provider")}
          providers={config.providersConfig}
          value={config.videoSubtitles.providerId}
          onChange={(providerId) =>
            update((current) => ({ videoSubtitles: { ...current.videoSubtitles, providerId } }))
          }
        />
        {/* "Off" lives here, not in the player's settings panel: it takes away
            the button that panel opens from, so it has to be undone somewhere
            the reader can still reach. */}
        <div className="flex flex-col gap-1 border-t pt-3">
          <p className="text-body">{t("optionsPage.subtitles.platformModes")}</p>
          {SUBTITLES_PLATFORMS.map((platform) => (
            <Row key={platform} label={SUBTITLES_PLATFORM_NAMES[platform]}>
              <Select
                value={config.videoSubtitles.platforms[platform] ?? "manual"}
                options={[
                  { value: "off", label: t("optionsPage.subtitles.platformModeOff") },
                  { value: "manual", label: t("optionsPage.subtitles.platformModeManual") },
                  { value: "auto", label: t("optionsPage.subtitles.platformModeAuto") },
                ]}
                onChange={(mode) =>
                  update((current) => ({
                    videoSubtitles: {
                      ...current.videoSubtitles,
                      platforms: {
                        ...current.videoSubtitles.platforms,
                        [platform]: mode as SubtitlesPlatformMode,
                      },
                    },
                  }))
                }
              />
            </Row>
          ))}
          <p className="text-caption text-muted-foreground">
            {t("optionsPage.subtitles.platformModesHint")}
          </p>
        </div>
      </Section>

      <Section title={t("optionsPage.otherFeatures.title")}>
        <Row label={t("optionsPage.otherFeatures.floatingButton")}>
          <Toggle
            checked={config.floatingButton.enabled}
            onChange={(enabled) =>
              update((current) => ({
                floatingButton: { ...current.floatingButton, enabled },
              }))
            }
          />
        </Row>
        <p className="text-caption text-muted-foreground">
          {t("optionsPage.otherFeatures.floatingButtonHint")}
        </p>
        <Row label={t("optionsPage.otherFeatures.translationHub")}>
          <Toggle
            checked={config.translationHub.enabled}
            onChange={(enabled) =>
              update((current) => ({
                translationHub: { ...current.translationHub, enabled },
              }))
            }
          />
        </Row>
        <p className="text-caption text-muted-foreground">
          {t("optionsPage.otherFeatures.translationHubHint")}
        </p>
        <div className="flex items-center justify-between gap-4 text-body">
          <span className="text-caption text-muted-foreground">
            {config.translationHub.shortcut
              ? t("optionsPage.otherFeatures.translationHubShortcut", [
                  formatShortcut(config.translationHub.shortcut),
                ])
              : t("optionsPage.otherFeatures.translationHubShortcutEmpty")}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void sendMessage("openPage", {
                url: browser.runtime.getURL(TRANSLATION_HUB_PAGE_PATH),
              })
            }
          >
            {t("optionsPage.otherFeatures.translationHubOpen")}
          </Button>
        </div>
        <Row label={t("optionsPage.otherFeatures.selection")}>
          <Toggle
            checked={config.selectionToolbar.enabled}
            onChange={(enabled) =>
              update((current) => ({
                selectionToolbar: { ...current.selectionToolbar, enabled },
              }))
            }
          />
        </Row>
        {/* The toolbar's switch and its translate action's are separate: a toolbar
            that is off takes the action with it, so the action's switch is shown
            disabled rather than pretending it still does something. */}
        <Row label={t("optionsPage.otherFeatures.selectionTranslate")}>
          <Toggle
            checked={config.selectionToolbar.features.translate.enabled}
            disabled={!config.selectionToolbar.enabled}
            onChange={(enabled) =>
              update((current) => ({
                selectionToolbar: {
                  ...current.selectionToolbar,
                  features: {
                    ...current.selectionToolbar.features,
                    translate: { ...current.selectionToolbar.features.translate, enabled },
                  },
                },
              }))
            }
          />
        </Row>
        {!config.selectionToolbar.enabled && (
          <p className="text-caption text-muted-foreground">
            {t("optionsPage.otherFeatures.selectionOffHint")}
          </p>
        )}
        {config.selectionToolbar.enabled && config.selectionToolbar.features.translate.enabled && (
          <ProviderSetting
            label={t("optionsPage.otherFeatures.selectionProvider")}
            providers={config.providersConfig}
            value={config.selectionToolbar.features.translate.providerId}
            onChange={(providerId) =>
              update((current) => ({
                selectionToolbar: {
                  ...current.selectionToolbar,
                  features: {
                    ...current.selectionToolbar.features,
                    translate: { ...current.selectionToolbar.features.translate, providerId },
                  },
                },
              }))
            }
          />
        )}
        <Row label={t("optionsPage.otherFeatures.inputTranslation")}>
          <Toggle
            checked={config.inputTranslation.enabled}
            onChange={(enabled) =>
              update((current) => ({ inputTranslation: { ...current.inputTranslation, enabled } }))
            }
          />
        </Row>
        {config.inputTranslation.enabled && (
          <ProviderSetting
            label={t("optionsPage.otherFeatures.inputProvider")}
            providers={config.providersConfig}
            value={config.inputTranslation.providerId}
            onChange={(providerId) =>
              update((current) => ({
                inputTranslation: { ...current.inputTranslation, providerId },
              }))
            }
          />
        )}
        <Row label={t("optionsPage.otherFeatures.contextMenu")}>
          <Toggle
            checked={config.contextMenu.enabled}
            onChange={(enabled) =>
              update((current) => ({ contextMenu: { ...current.contextMenu, enabled } }))
            }
          />
        </Row>
        <p className="text-caption text-muted-foreground">
          {t("optionsPage.otherFeatures.contextMenuHint")}
        </p>
      </Section>

      <Section title={t("optionsPage.siteControl.title")} hint={t("optionsPage.siteControl.hint")}>
        <Row label={t("optionsPage.siteControl.mode")}>
          <Select
            value={config.siteControl.mode}
            options={[
              { value: "blacklist", label: t("optionsPage.siteControl.blacklist") },
              { value: "whitelist", label: t("optionsPage.siteControl.whitelist") },
            ]}
            onChange={(mode) =>
              update((current) => ({
                siteControl: {
                  ...current.siteControl,
                  mode: mode as Config["siteControl"]["mode"],
                },
              }))
            }
          />
        </Row>
        {/* Only the list the chosen mode reads is shown: a blacklist entry means
            the opposite of a whitelist entry, and showing both invites reading
            the wrong one as active. */}
        <PatternListEditor
          key={`${config.siteControl.mode}:${siteControlPatterns.join("\n")}`}
          label={t(
            config.siteControl.mode === "blacklist"
              ? "optionsPage.siteControl.blacklistPatterns"
              : "optionsPage.siteControl.whitelistPatterns",
          )}
          patterns={siteControlPatterns}
          onChange={(patterns) =>
            update((current) => ({
              siteControl:
                current.siteControl.mode === "blacklist"
                  ? { ...current.siteControl, blacklistPatterns: patterns }
                  : { ...current.siteControl, whitelistPatterns: patterns },
            }))
          }
        />
        <p className="text-caption text-muted-foreground">
          {t("optionsPage.siteControl.patternsHint")}
        </p>
      </Section>

      <GlossarySection />

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("optionsPage.providers.deleteTitle", [pendingDelete?.providerName ?? ""])}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("optionsPage.providers.deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          {pendingDelete && describeRebinds(pendingDelete.plan).length > 0 && (
            <ul className="text-caption text-muted-foreground">
              {describeRebinds(pendingDelete.plan).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <AlertDialogFooter>
            <Button type="button" variant="outline" onClick={() => setPendingDelete(null)}>
              {t("optionsPage.providers.cancel")}
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDelete}>
              {t("optionsPage.providers.delete")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function Section({
  id,
  title,
  hint,
  children,
}: {
  id?: string
  title: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <section id={id} className="flex flex-col gap-3 rounded-lg border p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-heading">{title}</h2>
        {hint && <p className="text-caption text-muted-foreground">{hint}</p>}
      </div>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-4 text-body">
      <span>{label}</span>
      {children}
    </label>
  )
}

function PatternListEditor({
  label,
  patterns,
  onChange,
}: {
  label: string
  patterns: string[]
  onChange: (patterns: string[]) => void
}) {
  // Edited as a draft and written when the field loses focus: a half-typed line
  // ("exa") would otherwise be saved as a pattern that matches nothing. The
  // caller keys this component on the stored list, so a write that lands from
  // somewhere else remounts it with the new value instead of an effect syncing
  // the draft.
  const [draft, setDraft] = React.useState(patterns.join("\n"))

  const commit = () => {
    const next = draft
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
    if (next.join("\n") !== patterns.join("\n")) onChange(next)
  }

  return (
    <label className="flex flex-col gap-1 text-body">
      <span>{label}</span>
      <textarea
        className="min-h-24 rounded-lg border bg-background p-2 font-mono text-caption"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
      />
    </label>
  )
}

function Toggle({
  checked,
  onChange,
  disabled = false,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}) {
  return (
    <input
      type="checkbox"
      className="size-4 disabled:opacity-50"
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
    />
  )
}

function Select({
  value,
  options,
  onChange,
}: {
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  return (
    <select
      className="rounded-lg border bg-background px-2 py-1 text-body"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

function LanguageSelect({
  value,
  includeAuto = false,
  onChange,
}: {
  value: string
  includeAuto?: boolean
  onChange: (value: string) => void
}) {
  return (
    <select
      className="max-w-56 rounded-lg border bg-background px-2 py-1 text-body"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {includeAuto && <option value="auto">{t("optionsPage.translation.autoDetect")}</option>}
      {LANGUAGE_TAGS.map((tag) => (
        <option key={tag} value={tag}>
          {LANGUAGE_DISPLAY_NAMES.en[tag] ?? tag}
        </option>
      ))}
    </select>
  )
}

function ProviderSelect({
  providers,
  value,
  onChange,
}: {
  providers: Config["providersConfig"]
  value: string
  onChange: (providerId: string) => void
}) {
  const selected = providers.find((provider) => provider.id === value)

  return (
    <select
      className="max-w-56 rounded-lg border bg-background px-2 py-1 text-body"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {providers.map((provider) => (
        <option key={provider.id} value={provider.id} disabled={!provider.enabled}>
          {provider.enabled
            ? provider.name
            : t("optionsPage.providers.disabledName", [provider.name])}
        </option>
      ))}
      {/* A stored id whose row is gone must not render as a blank picker. */}
      {!selected && <option value={value}>{t("optionsPage.providers.missing")}</option>}
    </select>
  )
}

/**
 * A provider picker and, when the stored id names a provider that is switched
 * off, the line that explains why the feature cannot translate. The line sits
 * OUTSIDE the row's label: inside it, the label's accessible name would grow the
 * warning text, and the picker would stop answering to its own label.
 */
function ProviderSetting({
  label,
  providers,
  value,
  onChange,
}: {
  label: string
  providers: Config["providersConfig"]
  value: string
  onChange: (providerId: string) => void
}) {
  const selected = providers.find((provider) => provider.id === value)

  return (
    <>
      <Row label={label}>
        <ProviderSelect providers={providers} value={value} onChange={onChange} />
      </Row>
      {selected && !selected.enabled && (
        <p className="text-caption text-amber-600 dark:text-amber-400">
          {t("optionsPage.providers.selectedDisabled", [selected.name])}
        </p>
      )}
    </>
  )
}

export function ProviderRow({
  provider,
  canDelete,
  onChange,
  onDelete,
  highlightApiKey = false,
}: {
  provider: LLMProviderConfig
  canDelete: boolean
  onChange: (provider: LLMProviderConfig) => void
  onDelete: () => void
  /** Rings the key field once, for a route whose whole point is that field. */
  highlightApiKey?: boolean
}) {
  const [isApiKeyHighlighted, setIsApiKeyHighlighted] = React.useState(highlightApiKey)

  // The route is read once on mount, so the prop never flips back on. When it
  // is set, the ring has to let go on its own: a permanent highlight would read
  // as a validation error instead of a pointer.
  React.useEffect(() => {
    if (!highlightApiKey) {
      return undefined
    }
    const timer = window.setTimeout(
      () => setIsApiKeyHighlighted(false),
      API_KEY_HIGHLIGHT_DURATION_MS,
    )
    return () => window.clearTimeout(timer)
  }, [highlightApiKey])

  const modelValue = provider.model.isCustomModel
    ? (provider.model.customModel ?? "")
    : provider.model.model
  // The name is edited as a draft and written only when it is non-empty: an
  // empty name fails the config schema, and letting that reach the writer would
  // roll the whole write back and make the text vanish instead of saying why.
  // While there is no draft the input shows the stored name, so a write that
  // lands (or one that rolls back) is what the reader sees.
  const [nameDraft, setNameDraft] = React.useState<string | null>(null)
  const [isNameEmpty, setIsNameEmpty] = React.useState(false)
  const nameValue = nameDraft ?? provider.name

  const commitName = () => {
    const name = nameValue.trim()
    if (name === "") {
      setIsNameEmpty(true)
      return
    }
    setIsNameEmpty(false)
    setNameDraft(null)
    if (name !== provider.name) {
      onChange({ ...provider, name })
    }
  }

  const [models, setModels] = React.useState<string[] | null>(null)
  const [modelsError, setModelsError] = React.useState("")
  const [isLoadingModels, setIsLoadingModels] = React.useState(false)
  const [test, setTest] = React.useState<{
    status: "idle" | "testing" | "ok" | "error"
    message?: string
  }>({ status: "idle" })

  // A fetched list belongs to the base URL it came from. Changing the URL
  // drops the list and its error, and makes any answer still in flight stale,
  // so the row never shows or selects a model from the previous gateway.
  const modelsRequest = React.useRef(0)
  const previousBaseURL = React.useRef(provider.baseURL)
  React.useEffect(() => {
    if (previousBaseURL.current === provider.baseURL) {
      return
    }
    previousBaseURL.current = provider.baseURL
    modelsRequest.current += 1
    setModels(null)
    setModelsError("")
    setIsLoadingModels(false)
  }, [provider.baseURL])

  // The model list is a convenience, never a gate: a failed fetch leaves the
  // text field exactly as it was, and the model stays saveable by hand.
  const loadModels = async () => {
    const request = ++modelsRequest.current
    setIsLoadingModels(true)
    setModelsError("")
    try {
      const list = await fetchProviderModels(provider)
      if (request !== modelsRequest.current) {
        return
      }
      setModels(list)
      if (list.length === 0) {
        setModelsError(t("optionsPage.providers.modelsEmpty"))
      }
    } catch (error) {
      if (request !== modelsRequest.current) {
        return
      }
      setModels(null)
      setModelsError(error instanceof Error ? error.message : String(error))
    } finally {
      if (request === modelsRequest.current) {
        setIsLoadingModels(false)
      }
    }
  }

  const testProvider = async () => {
    // An empty model would reach the provider layer as a setup error worded for
    // developers. Answer in the row's own language instead.
    if (!modelValue.trim()) {
      setTest({ status: "error", message: t("optionsPage.providers.testNoModel") })
      return
    }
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
          : { status: "error", message: t("optionsPage.providers.testEmpty") },
      )
    } catch (error) {
      setTest({
        status: "error",
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }

  const routingGroupModels = models?.filter((id) => id.startsWith("auto/")) ?? []
  const otherModels = models?.filter((id) => !id.startsWith("auto/")) ?? []
  const chooseModel = (model: string) =>
    onChange({
      ...provider,
      model: { ...provider.model, isCustomModel: true, customModel: model },
    })

  // Typed fields write once the reader pauses — see `useDebouncedTextCommit`.
  const baseURL = useDebouncedTextCommit(provider.baseURL ?? "", (next) =>
    onChange({ ...provider, baseURL: next }),
  )
  const apiKey = useDebouncedTextCommit(provider.apiKey ?? "", (next) =>
    onChange({ ...provider, apiKey: next }),
  )
  const model = useDebouncedTextCommit(modelValue, chooseModel)

  return (
    <div
      id={providerRowAnchorId(provider.id)}
      className="flex flex-col gap-2 rounded-lg border p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <input
            className="w-56 rounded-lg border bg-background px-2 py-1 text-body font-medium"
            aria-label={t("optionsPage.providers.name")}
            aria-invalid={isNameEmpty}
            value={nameValue}
            onChange={(event) => {
              setNameDraft(event.target.value)
              setIsNameEmpty(false)
            }}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                commitName()
                event.currentTarget.blur()
              } else if (event.key === "Escape") {
                setNameDraft(null)
                setIsNameEmpty(false)
                event.currentTarget.blur()
              }
            }}
          />
          {isNameEmpty && (
            <p className="text-caption text-destructive">
              {t("optionsPage.providers.renameEmpty")}
            </p>
          )}
        </div>
        <Toggle
          checked={provider.enabled}
          onChange={(enabled) => onChange({ ...provider, enabled })}
        />
      </div>
      <Row label={t("optionsPage.providers.baseURL")}>
        <input
          className="w-72 rounded-lg border bg-background px-2 py-1 text-body"
          value={baseURL.value}
          placeholder="https://api.example.com/v1"
          onChange={(event) => baseURL.onChange(event.target.value)}
          onBlur={baseURL.flush}
        />
      </Row>
      <Row label={t("optionsPage.providers.apiKey")}>
        <input
          className={cn(
            "w-72 rounded-lg border bg-background px-2 py-1 text-body",
            isApiKeyHighlighted && "ring-2 ring-primary",
          )}
          type="password"
          autoComplete="off"
          value={apiKey.value}
          onChange={(event) => apiKey.onChange(event.target.value)}
          onBlur={apiKey.flush}
        />
      </Row>
      <Row label={t("optionsPage.providers.model")}>
        <div className="flex flex-col items-end gap-1">
          <div className="flex items-center gap-2">
            <input
              className="w-72 rounded-lg border bg-background px-2 py-1 text-body"
              value={model.value}
              onChange={(event) => model.onChange(event.target.value)}
              onBlur={model.flush}
            />
            {provider.provider === "openai-compatible" && (
              <button
                type="button"
                className="rounded-lg border px-2 py-1 text-caption disabled:opacity-50"
                disabled={!provider.baseURL || isLoadingModels}
                onClick={() => void loadModels()}
              >
                {isLoadingModels
                  ? t("optionsPage.providers.loadingModels")
                  : t("optionsPage.providers.loadModels")}
              </button>
            )}
          </div>
          {models && models.length > 0 && (
            <select
              className="max-w-72 rounded-lg border bg-background px-2 py-1 text-body"
              value={models.includes(modelValue) ? modelValue : ""}
              onChange={(event) => chooseModel(event.target.value)}
            >
              <option value="" disabled>
                {t("optionsPage.providers.pickModel")}
              </option>
              {routingGroupModels.length > 0 && (
                <optgroup label={t("optionsPage.providers.routingGroups")}>
                  {routingGroupModels.map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
                </optgroup>
              )}
              {otherModels.length > 0 && (
                <optgroup label={t("optionsPage.providers.models")}>
                  {otherModels.map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          )}
          {modelsError && (
            <p
              className="max-w-72 text-caption break-words whitespace-pre-wrap text-destructive"
              title={modelsError}
            >
              {modelsError}
            </p>
          )}
        </div>
      </Row>
      <div className="flex items-end justify-between gap-2">
        <button
          type="button"
          className="rounded-lg border px-2 py-1 text-caption text-destructive disabled:opacity-50"
          disabled={!canDelete}
          title={canDelete ? undefined : t("optionsPage.providers.keepOne")}
          aria-label={t("optionsPage.providers.deleteNamed", [provider.name])}
          onClick={onDelete}
        >
          {t("optionsPage.providers.delete")}
        </button>
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            className="rounded-lg border px-2 py-1 text-caption disabled:opacity-50"
            disabled={test.status === "testing"}
            onClick={() => void testProvider()}
          >
            {test.status === "testing"
              ? t("optionsPage.providers.testing")
              : t("optionsPage.providers.test")}
          </button>
          {test.status === "ok" && (
            <span className="text-caption text-emerald-600">
              {t("optionsPage.providers.testOk")}
            </span>
          )}
          {test.status === "error" && (
            <p
              className="max-w-72 text-caption break-words whitespace-pre-wrap text-destructive"
              title={test.message}
            >
              {test.message}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

interface GlossarySummary {
  id: string
  name: string
  enabled: boolean
}

/** A glossary's name, edited as a draft and written when the field is done. */
function GlossaryNameField({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  // Keyed on the stored name by the caller: a rename that lands remounts the
  // field instead of an effect syncing the draft.
  const [draft, setDraft] = React.useState(name)

  return (
    <input
      className="min-w-0 flex-1 rounded-lg border bg-background px-2 py-1 text-body"
      aria-label={t("optionsPage.glossary.namePlaceholder")}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const next = draft.trim()
        // The repository ignores an empty name; snapping back shows that.
        if (next === "" || next === name) {
          setDraft(name)
          return
        }
        onRename(next)
      }}
    />
  )
}

/**
 * The glossary: the one place a reader can tell the translator what a term
 * means in their field. Terms live in the extension database — never uploaded —
 * and apply to page, selection and subtitle prompts alike.
 *
 * Several glossaries can be kept, each with its own switch, so the terms for
 * one subject can stay out of everything else. The list shows the terms of the
 * one being edited; every row can be renamed, switched and deleted.
 */
export function GlossarySection() {
  const config = useAtomValue(configAtom)
  const [, writeConfig] = useAtom(writeConfigAtom)
  const [glossaries, setGlossaries] = React.useState<GlossarySummary[]>([])
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [terms, setTerms] = React.useState<{ id: string; source: string; target: string }[]>([])
  const [storedTermCount, setStoredTermCount] = React.useState(0)
  const [source, setSource] = React.useState("")
  const [target, setTarget] = React.useState("")
  const [newName, setNewName] = React.useState("")
  // Only the first load creates a glossary: doing it again after the last one
  // was deleted would bring it back under the reader's hands.
  const createdDefault = React.useRef(false)

  const load = React.useCallback(async () => {
    const { countGlossaryTerms, createGlossary, listGlossaries } =
      await import("@/utils/glossary/repository")
    let rows = await listGlossaries()
    if (rows.length === 0 && !createdDefault.current) {
      createdDefault.current = true
      // A reader who never made one still has somewhere to type a term.
      const created = await createGlossary(t("optionsPage.glossary.defaultName"))
      if (created.ok) rows = await listGlossaries()
    }
    setGlossaries(rows.map(({ id, name, enabled }) => ({ id, name, enabled })))
    setStoredTermCount(await countGlossaryTerms())
    setSelectedId((current) =>
      current !== null && rows.some((row) => row.id === current) ? current : (rows[0]?.id ?? null),
    )
  }, [])

  const refresh = React.useCallback(async (id: string) => {
    const { listGlossaryTerms } = await import("@/utils/glossary/repository")
    const rows = await listGlossaryTerms(id)
    setTerms(rows.map((row) => ({ id: row.id, source: row.source, target: row.target })))
  }, [])

  React.useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- reads the glossary table once on mount; there is no external subscription to sync with
    void load()
  }, [load])

  React.useEffect(() => {
    if (selectedId === null) return
    // oxlint-disable-next-line react/set-state-in-effect -- reads that glossary's terms when the shown one changes
    void refresh(selectedId)
  }, [refresh, selectedId])

  const add = async () => {
    if (!selectedId || !source.trim()) return
    const { bumpGlossaryRevision, saveGlossaryTerm } = await import("@/utils/glossary/repository")
    await saveGlossaryTerm(selectedId, {
      source: source.trim(),
      target: target.trim(),
      caseSensitive: false,
      // A term with no wording means "leave it alone", which is true whatever
      // the page is translated into; filing it under today's target language
      // would stop it firing the day the reader switches.
      targetLang: defaultGlossaryTargetLang(target, config.language.targetCode),
    })
    await bumpGlossaryRevision()
    setSource("")
    setTarget("")
    await refresh(selectedId)
    await load()
  }

  const remove = async (id: string) => {
    const { bumpGlossaryRevision, deleteGlossaryTerm } = await import("@/utils/glossary/repository")
    await deleteGlossaryTerm(id)
    await bumpGlossaryRevision()
    if (selectedId) await refresh(selectedId)
    await load()
  }

  const setEnabled = async (id: string, enabled: boolean) => {
    const { setGlossaryEnabled } = await import("@/utils/glossary/repository")
    await setGlossaryEnabled(id, enabled)
    setGlossaries((current) => current.map((row) => (row.id === id ? { ...row, enabled } : row)))
  }

  const rename = async (id: string, name: string) => {
    const { updateGlossaryMeta } = await import("@/utils/glossary/repository")
    await updateGlossaryMeta(id, { name })
    setGlossaries((current) => current.map((row) => (row.id === id ? { ...row, name } : row)))
  }

  const removeGlossary = async (id: string) => {
    const { deleteGlossary } = await import("@/utils/glossary/repository")
    await deleteGlossary(id)
    setSelectedId((current) => (current === id ? null : current))
    await load()
  }

  const create = async () => {
    const name = newName.trim()
    if (name === "") return
    const { createGlossary } = await import("@/utils/glossary/repository")
    const created = await createGlossary(name)
    if (!created.ok) {
      toastManager.add({ type: "error", title: t("optionsPage.glossary.createFailed") })
      return
    }
    setNewName("")
    setSelectedId(created.id)
    await load()
  }

  return (
    <Section title={t("optionsPage.glossary.title")} hint={t("optionsPage.glossary.hint")}>
      {/* The master switch comes before the list: it decides whether any of them
          reaches a prompt, and "off with N terms stored" is the one state a
          reader could mistake for a broken glossary. */}
      <div className="flex flex-col gap-1">
        <Row label={t("optionsPage.glossary.enabled")}>
          <Toggle
            checked={config.glossary.enabled}
            onChange={(enabled) =>
              void writeConfig((current) => ({ glossary: { ...current.glossary, enabled } })).catch(
                () => {
                  toastManager.add({
                    type: "error",
                    title: t("optionsPage.saveFailed"),
                    description: t("optionsPage.saveFailedHint"),
                  })
                },
              )
            }
          />
        </Row>
        <p className="text-caption text-muted-foreground">
          {t("optionsPage.glossary.enabledHint")}
        </p>
        {!config.glossary.enabled && storedTermCount > 0 && (
          <p className="text-caption text-amber-600 dark:text-amber-400">
            {t("optionsPage.glossary.disabledWithTerms", [String(storedTermCount)])}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        {glossaries.map((glossary) => (
          <div
            key={glossary.id}
            className={`flex flex-col gap-2 rounded-lg border p-3 ${
              glossary.id === selectedId ? "border-primary" : ""
            }`}
          >
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4"
                aria-label={t("optionsPage.glossary.enabledFor", [glossary.name])}
                checked={glossary.enabled}
                onChange={(event) => void setEnabled(glossary.id, event.target.checked)}
              />
              <GlossaryNameField
                key={glossary.name}
                name={glossary.name}
                onRename={(name) => void rename(glossary.id, name)}
              />
              <button
                type="button"
                className="text-caption whitespace-nowrap text-muted-foreground underline"
                aria-label={t("optionsPage.glossary.editFor", [glossary.name])}
                onClick={() => setSelectedId(glossary.id)}
              >
                {t("optionsPage.glossary.editTerms")}
              </button>
              <button
                type="button"
                className="text-caption whitespace-nowrap text-muted-foreground underline"
                aria-label={t("optionsPage.glossary.deleteFor", [glossary.name])}
                onClick={() => void removeGlossary(glossary.id)}
              >
                {t("optionsPage.glossary.delete")}
              </button>
            </div>
            {glossary.id === selectedId && (
              <div className="flex flex-col gap-2">
                {terms.length === 0 && (
                  <p className="text-caption text-muted-foreground">
                    {t("optionsPage.glossary.empty")}
                  </p>
                )}
                {terms.map((term) => (
                  <div key={term.id} className="flex items-center gap-2 text-body">
                    <span className="font-mono">{term.source}</span>
                    <span className="text-muted-foreground">→</span>
                    <span className="font-mono">{term.target || "—"}</span>
                    <button
                      type="button"
                      className="ml-auto text-caption text-muted-foreground underline"
                      onClick={() => void remove(term.id)}
                    >
                      {t("optionsPage.glossary.remove")}
                    </button>
                  </div>
                ))}
                <div className="flex items-center gap-2">
                  <input
                    className="w-48 rounded-lg border bg-background px-2 py-1 text-body"
                    value={source}
                    placeholder={t("optionsPage.glossary.source")}
                    onChange={(event) => setSource(event.target.value)}
                  />
                  <input
                    className="w-48 rounded-lg border bg-background px-2 py-1 text-body"
                    value={target}
                    placeholder={t("optionsPage.glossary.target")}
                    onChange={(event) => setTarget(event.target.value)}
                  />
                  <button
                    className="rounded-lg border px-3 py-1 text-body"
                    type="button"
                    onClick={() => void add()}
                  >
                    {t("optionsPage.glossary.add")}
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2 border-t pt-3">
        <input
          className="w-48 rounded-lg border bg-background px-2 py-1 text-body"
          aria-label={t("optionsPage.glossary.newName")}
          value={newName}
          placeholder={t("optionsPage.glossary.newName")}
          onChange={(event) => setNewName(event.target.value)}
        />
        <button
          className="rounded-lg border px-3 py-1 text-body"
          type="button"
          onClick={() => void create()}
        >
          {t("optionsPage.glossary.create")}
        </button>
      </div>
    </Section>
  )
}
