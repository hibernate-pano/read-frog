---
"@read-frog/extension": patch
---

fix(subtitles): show a failed or empty caption load, and make "off" stick

A caption track whose file could not be read, or whose file has no cues, now
replaces the loading label with an action: "Retry" for a file that failed, and
the video's no-captions message for an empty one. Turning a site off in the
options page takes the subtitle button and overlay away on the open page, and
the settings panel shows that the site is off with a "Restore auto-start" action
instead of an unchecked switch that would overwrite the choice.

The floating button no longer goes dead for configs upgraded from v038: their
retired "panel" click action is migrated to page translation, and any config
still carrying it translates on click.
