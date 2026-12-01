import { IconSettings } from "@tabler/icons-react"
import { useAtom, useAtomValue } from "jotai"
import { browser } from "#imports"
import { ProviderOptionContent } from "@/components/llm-providers/provider-selector"
import { useTheme } from "@/components/providers/theme-provider"
import { Button } from "@/components/ui/base-ui/button"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/base-ui/select"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { i18n } from "@/utils/i18n"
import { createLogger } from "@/utils/logging/logger"
import { buildProviderConfigRoute } from "@/utils/navigation"
import { getSelectableProvidersForCapability } from "@/utils/providers/provider-registry"
import { selectedProviderIdsAtom } from "../atoms"

const log = createLogger("translation-hub/translation-service-dropdown")

export function TranslationServiceDropdown() {
  const { theme } = useTheme()
  const [selectedIds, setSelectedIds] = useAtom(selectedProviderIdsAtom)
  const providersConfig = useAtomValue(configFieldsAtomMap.providersConfig)

  const handleConfigureAPI = async () => {
    // The gear configures keys for the services in the picker: land on the
    // first one selected, or the first configured one when none is.
    const providerId = selectedIds[0] ?? providersConfig[0]?.id
    try {
      await browser.tabs.create({
        url: browser.runtime.getURL(
          providerId
            ? `/options.html#${buildProviderConfigRoute(providerId, {
                highlightApiKey: true,
              })}`
            : "/options.html#/api-providers",
        ),
      })
    } catch (error) {
      log.error("Failed to open the API provider settings", { error })
    }
  }

  // Every option is one the reader configured themselves: this build talks to
  // no Read Frog server, so there is no hosted model list to offer.
  const selectableProviders = getSelectableProvidersForCapability(
    "pageTranslation",
    providersConfig,
    selectedIds,
  )

  return (
    <div className="order-3 flex w-full min-w-0 items-center gap-2 min-[408px]:order-none min-[408px]:w-auto">
      <Select multiple value={selectedIds} onValueChange={setSelectedIds}>
        <SelectTrigger className="w-52 min-w-0 flex-1 min-[408px]:flex-initial">
          <SelectValue className="min-w-0" placeholder={i18n.t("translateService.selectServices")}>
            {selectedIds.length > 0 ? (
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate">{i18n.t("translateService.translationProviders")}</span>
                <span className="shrink-0 rounded-full bg-primary px-2 py-1 text-caption text-primary-foreground">
                  {selectedIds.length}
                </span>
              </div>
            ) : (
              <span className="text-muted-foreground">
                {i18n.t("translateService.selectServices")}
              </span>
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {selectableProviders.length > 0 && (
            <SelectGroup>
              <SelectLabel>{i18n.t("translateService.llmModels")}</SelectLabel>
              {selectableProviders.map((provider) => (
                <SelectItem key={provider.id} value={provider.id}>
                  <ProviderOptionContent provider={provider} theme={theme} />
                </SelectItem>
              ))}
            </SelectGroup>
          )}
        </SelectContent>
      </Select>

      <Button
        variant="outline"
        size="icon"
        className="shrink-0"
        onClick={handleConfigureAPI}
        title={i18n.t("translateService.configureAPI")}
      >
        <IconSettings />
      </Button>
    </div>
  )
}
