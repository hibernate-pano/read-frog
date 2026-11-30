---
"@read-frog/extension": patch
---

fix(options): let the glossary be switched off from the settings page

The glossary has a stored on/off switch that every translation prompt reads, but
the settings page only let a reader add and remove terms: once a term was stored,
nothing in the UI could stop it affecting translations. The glossary section now
opens with that switch, says what turning it off does, and — when it is off while
terms are still stored — says how many are kept.
