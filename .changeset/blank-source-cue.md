---
"@read-frog/extension": patch
---

fix(subtitles): stop sending blank source cues to the model

A subtitle track can contain cues with no text. Those cues used to go out with
the rest of the group, could only come back blank, and — now that a blank answer
counts as missing — made the group fail and retry every ten seconds. A cue with
no source text is now answered with its own empty text without a request, and a
group of nothing but blank cues sends nothing at all.
