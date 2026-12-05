import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { Button } from "@/components/ui/base-ui/button"
import { Textarea } from "@/components/ui/base-ui/textarea"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { DEFAULT_TRANSLATE_PROMPT_ID } from "@/utils/constants/prompt"
import { i18n } from "@/utils/i18n"
import {
  inputTextAtom,
  sourceLangCodeAtom,
  targetLangCodeAtom,
  translateRequestAtom,
} from "../atoms"
import { getHubPromptConfig } from "../prompt"

function isMacPlatform(): boolean {
  const platform =
    (navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.userAgent
  return /Mac/i.test(platform)
}

export function TextInput() {
  const [value, setValue] = useAtom(inputTextAtom)
  const sourceLangCode = useAtomValue(sourceLangCodeAtom)
  const targetLangCode = useAtomValue(targetLangCodeAtom)
  const setTranslateRequest = useSetAtom(translateRequestAtom)
  const hubConfig = useAtomValue(configFieldsAtomMap.translationHub)
  const pageTranslation = useAtomValue(configFieldsAtomMap.pageTranslation)
  const providersConfig = useAtomValue(configFieldsAtomMap.providersConfig)

  const handleTranslate = () => {
    if (!value.trim() || providersConfig.length === 0) return
    setTranslateRequest({
      inputText: value,
      sourceLanguage: sourceLangCode,
      targetLanguage: targetLangCode,
      timestamp: Date.now(),
      promptConfig: getHubPromptConfig(
        hubConfig.promptId ??
          pageTranslation.customPromptsConfig.promptId ??
          DEFAULT_TRANSLATE_PROMPT_ID,
        pageTranslation.customPromptsConfig,
      ),
    })
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      handleTranslate()
    }
  }

  return (
    <div className="relative">
      <Textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={i18n.t("translationHub.inputPlaceholder")}
        className="h-96 min-h-0 resize-none px-4 pt-3 pb-12 text-reader!"
        style={{ userSelect: "text" }}
      />

      <div className="absolute right-3 bottom-3 flex items-center gap-1">
        <Button
          onClick={handleTranslate}
          disabled={!value.trim() || providersConfig.length === 0}
          size="sm"
        >
          {i18n.t("translationHub.translate")}
          <span className="ml-2 text-caption">{isMacPlatform() ? "⌘↵" : "Ctrl+Enter"}</span>
        </Button>
      </div>
    </div>
  )
}
