---
"@read-frog/extension": patch
---

fix(subtitles): treat a blank translation as missing instead of showing an empty line

A grouped subtitle request can come back with a cue answered by an empty string.
That used to count as translated, so the line rendered blank and was never asked
for again. Such a cue now stays missing, is included in the one re-ask that
already follows a short answer, and — if it comes back blank again — keeps its
original text through the existing failure handling. The re-ask is still a single
request, never a loop.
