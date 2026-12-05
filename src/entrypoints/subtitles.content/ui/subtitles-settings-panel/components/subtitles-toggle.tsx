import { IconSubtitles } from "@tabler/icons-react"
import { useAtomValue } from "jotai"
import { Switch } from "@/components/ui/base-ui/switch"
import { i18n } from "@/utils/i18n"
import { subtitlesVisibleAtom } from "../../../atoms"
import { useSubtitlesUI } from "../../subtitles-ui-context"
import { SubtitlesSettingsItem } from "./subtitles-settings-item"

export function SubtitlesToggle() {
  const title = `${i18n.t("popupSetup.title")} ${i18n.t("options.videoSubtitles.title")}`
  const switchId = "read-frog-subtitles-toggle"

  const isVisible = useAtomValue(subtitlesVisibleAtom)
  const { toggleSubtitles } = useSubtitlesUI()

  return (
    <SubtitlesSettingsItem
      icon={<IconSubtitles className="size-3.5" />}
      label={title}
      labelFor={switchId}
    >
      <Switch
        id={switchId}
        checked={isVisible}
        onCheckedChange={(checked) => toggleSubtitles(checked)}
        tone="glass"
        aria-label={title}
      />
    </SubtitlesSettingsItem>
  )
}
