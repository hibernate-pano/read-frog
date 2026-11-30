---
"@read-frog/extension": patch
---

fix(options): let the selection context menu be switched off

`contextMenu.enabled` already decided whether the background script registers the
right-click items, but nothing in the settings page wrote it, so a reader who did
not want the menu had no way to remove it. The other-features section now has that
switch, with a line saying what it adds.
