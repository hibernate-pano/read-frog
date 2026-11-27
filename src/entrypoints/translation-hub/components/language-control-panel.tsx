import { Icon } from "@iconify/react/offline"
import debounce from "debounce"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { useEffect, useMemo } from "react"
import { Button } from "@/components/ui/base-ui/button"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { detectLanguage } from "@/utils/content/language"
import { i18n } from "@/utils/i18n"
import {
  detectedLangCodeAtom,
  detectedSourceLangCodeAtom,
  exchangeLangCodesAtom,
  inputTextAtom,
  sourceLangCodeAtom,
  targetLangCodeAtom,
} from "../atoms"
import { SearchableLanguageSelector } from "./searchable-language-selector"

export function LanguageControlPanel() {
  const [sourceLangCode, setSourceLangCode] = useAtom(sourceLangCodeAtom)
  const [targetLangCode, setTargetLangCode] = useAtom(targetLangCodeAtom)
  const exchangeLangCodes = useSetAtom(exchangeLangCodesAtom)
  const inputText = useAtomValue(inputTextAtom)
  const setDetectedSourceLangCode = useSetAtom(detectedSourceLangCodeAtom)
  const detectedLangCode = useAtomValue(detectedLangCodeAtom)
  const languageDetection = useAtomValue(configFieldsAtomMap.languageDetection)

  // Debounced language detection from input text
  const enableLLM = languageDetection.mode === "llm"
  const debouncedDetect = useMemo(
    () =>
      debounce(async (text: string) => {
        const detected = await detectLanguage(text, {
          minLength: 1,
          enableLLM,
        })
        setDetectedSourceLangCode(detected)
      }, 1000),
    [setDetectedSourceLangCode, enableLLM],
  )

  useEffect(() => {
    void debouncedDetect(inputText)
    return () => debouncedDetect.clear()
  }, [inputText, debouncedDetect])

  return (
    <div className="@container/language-pair w-full">
      <div className="flex w-full flex-col gap-2 language-pair-row:flex-row language-pair-row:items-center language-pair-row:gap-3">
        <SearchableLanguageSelector
          className="min-w-0 language-pair-row:flex-1"
          value={sourceLangCode}
          onValueChange={setSourceLangCode}
          detectedLangCode={detectedLangCode}
          label={i18n.t("side.sourceLang")}
        />

        {/* Stacked, the exchange control is its own 24px row between the two triggers; side by
            side it goes back into the line, bottom-aligned with the triggers. */}
        <div className="flex h-6 shrink-0 items-center justify-center language-pair-row:h-auto language-pair-row:self-end language-pair-row:pb-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-6 language-pair-row:size-8"
            onClick={exchangeLangCodes}
            title={i18n.t("translationHub.exchangeLanguages")}
          >
            <Icon icon="tabler:arrows-exchange" className="h-4 w-4" />
          </Button>
        </div>

        <SearchableLanguageSelector
          className="min-w-0 language-pair-row:flex-1"
          value={targetLangCode}
          onValueChange={(value) => {
            if (value !== "auto") void setTargetLangCode(value)
          }}
          label={i18n.t("side.targetLang")}
        />
      </div>
    </div>
  )
}
