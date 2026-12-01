---
"@read-frog/extension": patch
---

fix(options): land an API key prompt on the provider and its key field

The selection popup, the translation hub's gear and the subtitles summary used
to open the settings page at the top of the provider list, so a reader who was
told to enter a key still had to find both the provider and the field. Those
links now name the provider they came from: the page scrolls its row into view
and rings the key input for a couple of seconds, then the ring goes away.
