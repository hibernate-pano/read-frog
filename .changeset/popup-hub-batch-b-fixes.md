---
"@read-frog/extension": patch
---

fix(popup,translation-hub): require API key for configured providers and improve hub discoverability

The popup now treats a provider as configured only when its API key is present for providers that require one, picks the first enabled provider instead of always showing the first configured provider, and shows clear disabled/empty states when providers are unavailable. Dead popup atoms were removed, and both the popup and settings page now link to the Translation Hub with its shortcut. The Translation Hub also shows an add-provider path and disables translation when no providers are configured.
