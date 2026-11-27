import type { LanguageTag } from "@read-frog/definitions"
import type { ComponentProps } from "react"
import type { LanguageItem } from "./language-combobox-options"
import { useMemo } from "react"
import { Button } from "@/components/ui/base-ui/button"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from "@/components/ui/base-ui/combobox"
import { i18n } from "@/utils/i18n"
import { cn } from "@/utils/styles/utils"
import { filterLanguage, getLanguageItems } from "./language-combobox-options"

function AutoBadge() {
  return <span className="rounded-full bg-muted px-1 text-caption">auto</span>
}

interface LanguageComboboxProps<T extends string> {
  // `NoInfer` so `items` alone decides `T`. Inferring from `value` instead would
  // narrow `T` to whatever a caller's state happens to be typed as — a page
  // holding a `LanguageTag` would lose `"auto"` from its own handler, and
  // its guard against it would become a dead comparison.
  value: NoInfer<T>
  onValueChange: (value: NoInfer<T>) => void
  /**
   * The rows to offer. Omit for the languages plus `auto`, which is what every
   * surface beside a page wants; pass your own to offer a different pinned row —
   * `getGlossaryTargetLanguageItems` is the one caller doing that today.
   */
  items?: LanguageItem<T>[]
  detectedLangCode?: LanguageTag
  /** Offers auto under a fixed name, for callers with no page to detect a language from. */
  autoLabel?: string
  placeholder?: string
  /** The trigger's size, as a `Button` variant — `sm` matches the settings selects. */
  triggerSize?: ComponentProps<typeof Button>["size"]
  className?: string
}

export function LanguageCombobox<T extends string = LanguageTag | "auto">({
  value,
  onValueChange,
  items,
  detectedLangCode,
  autoLabel,
  placeholder,
  triggerSize,
  className,
}: LanguageComboboxProps<T>) {
  const languageItems = useMemo(() => {
    if (items) return items
    // The rows built here are `LanguageTag | "auto"`, which is exactly the
    // default `T`. A caller whose values are anything else — the glossary's
    // `all` — has to pass `items`, because there are no rows this branch could
    // build for it.
    return getLanguageItems(detectedLangCode, autoLabel) as LanguageItem<T>[]
  }, [items, detectedLangCode, autoLabel])

  return (
    <Combobox
      value={languageItems.find((item) => item.value === value) ?? null}
      onValueChange={(item) => {
        if (item) onValueChange(item.value)
      }}
      items={languageItems}
      filter={filterLanguage}
      autoHighlight
    >
      <ComboboxTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size={triggerSize}
            className={cn("w-full min-w-0 justify-between font-normal", className)}
          />
        }
      >
        {/* `ComboboxValue` renders no element of its own, so both children below land
            directly in the trigger's flex row. */}
        <ComboboxValue placeholder={placeholder ?? i18n.t("translationHub.searchLanguages")}>
          {(item: LanguageItem<T> | null) => (
            /* The text is the full name either way; truncation is visual only. The title is
               there for the pointer when the label is cut. */
            <span
              className="min-w-0 flex-1 truncate text-left"
              title={item ? item.label : undefined}
            >
              {item?.label ?? placeholder ?? i18n.t("translationHub.searchLanguages")}
            </span>
          )}
        </ComboboxValue>
      </ComboboxTrigger>
      <ComboboxContent>
        <ComboboxInput
          showTrigger={false}
          placeholder={placeholder ?? i18n.t("translationHub.searchLanguages")}
        />
        <ComboboxList>
          {(item: LanguageItem<T>) => (
            <ComboboxItem key={item.value} value={item}>
              {item.label}
              {/* The badge is what marks a language name as the auto row; an `autoLabel`
                  already says so in words, so it would only repeat itself. */}
              {item.value === "auto" && !autoLabel && <AutoBadge />}
            </ComboboxItem>
          )}
        </ComboboxList>
        <ComboboxEmpty>{i18n.t("translationHub.noLanguagesFound")}</ComboboxEmpty>
      </ComboboxContent>
    </Combobox>
  )
}
