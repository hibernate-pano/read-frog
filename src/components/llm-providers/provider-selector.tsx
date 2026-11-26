import type { ComponentProps } from "react"
import type { Theme } from "@/types/config/theme"
import type { ProviderSelectorOption } from "@/utils/providers/provider-display"
import ProviderIcon from "@/components/provider-icon"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/base-ui/select"
import { getProviderLogo, getProviderName } from "@/utils/providers/provider-display"
import { useTheme } from "../providers/theme-provider"

/**
 * The provider menu of this build. There is one group — the user's own
 * providers — because there is nothing else to offer: no hosted models, no
 * machine translators.
 */

export function ProviderOptionContent({
  provider,
  theme,
  textClassName,
}: {
  provider: ProviderSelectorOption
  theme: Theme
  textClassName?: string
}) {
  return (
    <ProviderIcon
      logo={getProviderLogo(provider, theme)}
      name={getProviderName(provider)}
      size="sm"
      textClassName={textClassName}
    />
  )
}

interface ProviderSelectorProps {
  providers: ProviderSelectorOption[]
  value: string
  onChange: (id: string) => void
  placeholder?: string
  className?: string
  /** Applied to the selected provider's name in the trigger, not to the list items. */
  triggerNameClassName?: string
  triggerSize?: ComponentProps<typeof SelectTrigger>["size"]
  selectContentProps?: Pick<
    ComponentProps<typeof SelectContent>,
    "container" | "positionerClassName" | "align"
  >
}

export default function ProviderSelector({
  providers,
  value,
  onChange,
  placeholder,
  className,
  triggerNameClassName,
  triggerSize = "default",
  selectContentProps,
}: ProviderSelectorProps) {
  const { theme } = useTheme()
  const currentProvider = providers.find((provider) => provider.id === value) ?? null

  return (
    <Select<ProviderSelectorOption>
      value={currentProvider}
      onValueChange={(provider) => {
        if (!provider) return
        onChange(provider.id)
      }}
      itemToStringValue={(provider) => provider.id}
      disabled={providers.length === 0}
    >
      <SelectTrigger className={className} size={triggerSize}>
        <SelectValue placeholder={placeholder} className="min-w-0 overflow-visible!">
          {(provider: ProviderSelectorOption | null) =>
            provider ? (
              <ProviderOptionContent
                provider={provider}
                theme={theme}
                textClassName={triggerNameClassName}
              />
            ) : (
              placeholder
            )
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent {...selectContentProps}>
        <SelectGroup>
          {providers.map((provider) => (
            <SelectItem key={provider.id} value={provider}>
              <ProviderOptionContent provider={provider} theme={theme} />
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
