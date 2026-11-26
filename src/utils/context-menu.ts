import type { Config } from "@/types/config/config"
import type { FeatureTag } from "@/utils/features"
import { isShown } from "@/utils/features"
import { i18n } from "@/utils/i18n"

export const MENU_ID_TRANSLATE = "read-frog-translate"
export const MENU_ID_SELECTION_TRANSLATE = "read-frog-selection-translate"

export interface SelectionContextMenuItem {
  id: string
  /** `%s` stands for the selected text; the browser fills it in. */
  title: string
}

/**
 * What the page item, "Translate", needs on in simple mode: the context menu, and page
 * translation, which it toggles.
 */
export const PAGE_CONTEXT_MENU_ITEM_FEATURES = [
  "contextMenu",
  "pageTranslation",
] as const satisfies FeatureTag

/**
 * The items Read Frog adds to the right-click menu of a text selection. The
 * background creates the menu from this list, so the menu and the code that
 * handles a click cannot drift apart.
 */
export function getSelectionContextMenuItems(config: Config): SelectionContextMenuItem[] {
  // Translation is the only selection action left: reading aloud needed the
  // hosted TTS service, and custom AI actions were removed with the rest of the
  // prompt-driven extras.
  const items: (SelectionContextMenuItem & { feature?: FeatureTag })[] = [
    { id: MENU_ID_SELECTION_TRANSLATE, title: i18n.t("contextMenu.translateSelection") },
  ]
  return items
    .filter((item) => isShown(config, item.feature))
    .map(({ id, title }) => ({ id, title }))
}
