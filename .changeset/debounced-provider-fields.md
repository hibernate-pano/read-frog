---
"@read-frog/extension": patch
---

fix(options): save provider fields once typing pauses, and at once on blur

The base URL, API key and model fields wrote the whole config on every
keystroke, so typing a long key queued dozens of full-document saves. They
now write once the reader pauses, and a blur or a page close writes the last
word immediately, so nothing typed is lost.
