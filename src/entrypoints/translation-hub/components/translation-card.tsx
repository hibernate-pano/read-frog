import { Icon } from "@iconify/react"
import { useMutation } from "@tanstack/react-query"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { useEffect, useEffectEvent, useRef } from "react"
import ProviderIcon from "@/components/provider-icon"
import { useTheme } from "@/components/providers/theme-provider"
import { Button } from "@/components/ui/base-ui/button"
import { anchoredToastManager } from "@/components/ui/base-ui/toast"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { PROVIDER_ITEMS } from "@/utils/constants/providers"
import { resolveGlossaryTerms } from "@/utils/glossary/active-matcher"
import { executeTranslate } from "@/utils/host/translate/execute-translate"
import { prepareTranslationText } from "@/utils/host/translate/text-preparation"
import { i18n } from "@/utils/i18n"
import { getTranslatePromptFromConfig } from "@/utils/prompts/translate"
import { resolveProviderRefForCapability } from "@/utils/providers/provider-registry"
import { cn } from "@/utils/styles/utils"
import {
  selectedProviderIdsAtom,
  translateRequestAtom,
  translationCardExpandedStateAtom,
} from "../atoms"

interface TranslationCardProps {
  providerId: string
  isExpanded: boolean
  onExpandedChange: (expanded: boolean) => void
}

export function TranslationCard({
  providerId,
  isExpanded,
  onExpandedChange,
}: TranslationCardProps) {
  const { theme } = useTheme()
  const request = useAtomValue(translateRequestAtom)
  const language = useAtomValue(configFieldsAtomMap.language)
  const glossary = useAtomValue(configFieldsAtomMap.glossary)
  const providersConfig = useAtomValue(configFieldsAtomMap.providersConfig)
  const [selectedProviderIds, setSelectedProviderIds] = useAtom(selectedProviderIdsAtom)
  const setExpandedById = useSetAtom(translationCardExpandedStateAtom)

  // Every provider in this build is the reader's own: one row in the settings,
  // one key, one model. There is no hosted model list to fetch and no plan to
  // be refused.
  const provider = resolveProviderRefForCapability("pageTranslation", providersConfig, providerId)
  const providerLogo =
    provider?.kind === "local" ? PROVIDER_ITEMS[provider.config.provider].logo(theme) : undefined

  // Track request IDs to ignore stale responses from slow providers
  const requestIdRef = useRef(0)
  const abortControllerRef = useRef<AbortController | null>(null)
  const copyButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => () => abortControllerRef.current?.abort(), [])

  const mutation = useMutation({
    mutationKey: ["translate", providerId],
    meta: { suppressToast: true },
    mutationFn: async (req: NonNullable<typeof request>) => {
      const myRequestId = ++requestIdRef.current
      abortControllerRef.current?.abort()
      const abortController = new AbortController()
      abortControllerRef.current = abortController

      if (!provider) throw new Error("Provider not found")

      const langConfig = {
        sourceCode: req.sourceLanguage,
        targetCode: req.targetLanguage,
        level: language.level,
      }
      const preparedText = prepareTranslationText(req.inputText)
      const glossaryTerms = (
        await resolveGlossaryTerms(preparedText, glossary.enabled, req.targetLanguage)
      ).terms
      if (abortController.signal.aborted) return undefined

      const promptResolver = async (targetLang: string, input: string) =>
        getTranslatePromptFromConfig({ customPromptsConfig: req.promptConfig }, targetLang, input, {
          glossaryTerms,
        })

      const result = await executeTranslate(
        preparedText,
        langConfig,
        provider.config,
        promptResolver,
        {
          // Typed newlines are always meaningful, as in input translation.
          preserveLineBreaks: true,
          signal: abortController.signal,
        },
      )

      // Ignore stale responses - return undefined to silently discard
      if (requestIdRef.current !== myRequestId) {
        return undefined
      }

      return result
    },
  })

  const requestTranslation = () => {
    if (request?.inputText.trim()) {
      mutation.mutate(request)
    }
  }

  // Trigger translation when request changes
  const triggerTranslation = useEffectEvent(requestTranslation)

  useEffect(() => {
    triggerTranslation()
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the dependencies are re-run triggers, not values the effect body reads
  }, [request?.timestamp])

  const handleCopy = () => {
    if (mutation.data) {
      void navigator.clipboard.writeText(mutation.data)
      if (!copyButtonRef.current) return

      anchoredToastManager.add({
        data: { tooltipStyle: true },
        id: `translation-copy-${providerId}`,
        positionerProps: {
          anchor: copyButtonRef.current,
          sideOffset: 6,
        },
        title: i18n.t("translationHub.copiedToClipboard"),
      })
    }
  }

  const handleRemove = () => {
    void setSelectedProviderIds(selectedProviderIds.filter((id) => id !== providerId))
    setExpandedById((prev) => {
      if (!(providerId in prev)) return prev

      const next = { ...prev }
      delete next[providerId]
      return next
    })
  }

  if (!provider) return null

  const hasContent = mutation.isError || (mutation.data !== undefined && mutation.data !== "")

  return (
    <div className="rounded-lg border bg-card">
      <div
        className={cn(
          "flex items-center justify-between px-3 py-2",
          hasContent && isExpanded && "border-b",
        )}
      >
        <div className="flex items-center space-x-2">
          {providerLogo ? (
            <ProviderIcon logo={providerLogo} name={provider.name} size="sm" />
          ) : (
            <div className="flex h-5 w-5 items-center justify-center rounded-lg bg-muted text-caption text-muted-foreground">
              ?
            </div>
          )}
        </div>
        <div className="flex items-center space-x-1">
          {mutation.isPending && (
            <Icon icon="tabler:loader-2" className="h-4 w-4 animate-spin text-muted-foreground" />
          )}
          {!mutation.isPending && hasContent && (
            <Button
              variant="ghost"
              size="icon"
              onClick={requestTranslation}
              className="h-7 w-7"
              title={i18n.t("translationHub.retryTranslation")}
            >
              <Icon icon="tabler:refresh" className="h-3.5 w-3.5" />
            </Button>
          )}
          {mutation.data && !mutation.isPending && (
            <Button
              ref={copyButtonRef}
              variant="ghost"
              size="icon"
              onClick={handleCopy}
              className="h-7 w-7"
              title={i18n.t("translationHub.copyTranslation")}
            >
              <Icon icon="tabler:copy" className="h-3.5 w-3.5" />
            </Button>
          )}
          {hasContent && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onExpandedChange(!isExpanded)}
              className="h-7 w-7"
              title={i18n.t(
                isExpanded ? "translationHub.collapseCard" : "translationHub.expandCard",
              )}
              aria-label={i18n.t(
                isExpanded ? "translationHub.collapseCard" : "translationHub.expandCard",
              )}
              aria-expanded={isExpanded}
            >
              <Icon
                icon={isExpanded ? "tabler:chevron-up" : "tabler:chevron-down"}
                className="h-3.5 w-3.5"
              />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={handleRemove}
            className="h-7 w-7"
            title={i18n.t("translationHub.deleteCard")}
          >
            <Icon icon="tabler:x" className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {hasContent && isExpanded && (
        <div className="p-3">
          {mutation.isError ? (
            <div>
              <div className="mb-1 flex items-center space-x-2 text-destructive">
                <Icon icon="tabler:alert-circle" className="h-4 w-4" />
                <span className="text-body font-medium">
                  {i18n.t("translationHub.translationFailed")}
                </span>
              </div>
              <p className="text-body break-words whitespace-pre-wrap text-muted-foreground">
                {mutation.error instanceof Error
                  ? mutation.error.message
                  : i18n.t("translationHub.translationFailedFallback")}
              </p>
            </div>
          ) : (
            <div
              key={mutation.data}
              className="animate-in bg-[var(--rf-reader-paper)] font-serif text-reader whitespace-pre-wrap text-[var(--rf-reader-ink)] duration-300 fade-in"
            >
              {mutation.data}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
