---
"@read-frog/extension": patch
---

fix(options): expose site control on the settings page

`siteControl` decides where the extension runs at all — the background injection,
the content runtimes and the subtitles loader all ask `isSiteEnabled` — but the
settings page had no way to reach it, so the only way to keep the extension off one
site was to disable it everywhere. A site-control section now chooses blacklist or
whitelist mode and edits that mode's pattern list, one pattern per line. Only the
list the chosen mode reads is shown, and it is written when the field loses focus,
so a half-typed line is never saved as a pattern.
