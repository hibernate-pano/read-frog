---
"@read-frog/extension": patch
---

fix(options): say the recovered-settings download contains API keys

The recovery notice's download button said only "Download the original
settings", but that file is the stored config exactly as it was, keys
included. The button now says so; what the download contains is unchanged.
