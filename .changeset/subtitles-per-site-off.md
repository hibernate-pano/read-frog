---
"@read-frog/extension": patch
---

fix(options): let subtitles be switched off per site

The subtitles settings panel only offered "start automatically" and left "off" to
the settings page, which had no such option — so a reader who wanted no subtitles
on one site had to turn them off everywhere. The video-subtitles section now lists
each platform with its three modes: off, from the player button, and start
automatically. That is the same `videoSubtitles.platforms` value the subtitles
runtime already reads, so off means no subtitle sidebar on that site at all, and
picking another mode brings it back.
