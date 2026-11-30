---
"@read-frog/extension": patch
---

fix(options): expose the floating button, the translation hub and language detection

Three stored settings had no UI at all: the page-corner floating button and the
translation hub could not be switched off, and language detection could not move
between its built-in method and an AI model. The other-features section now has
the two switches, with a line each saying what they do, and the translation
section has the detection choice. Picking the AI model selects a provider that can
run detection in the same save; when none can, the change is refused and a hint
says why instead of leaving the setting pointing at nothing.
