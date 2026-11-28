---
"@read-frog/extension": patch
---

fix(brand): ship the fork's own name and description

The manifest still showed the upstream name and a description promising
flashcards, a feature this build does not have. Both locales now carry the
decided name 陪读蛙 Lite and a description limited to what this build does:
bilingual page translation, selection and input translation, and video
subtitles.

The build also carries no sponsor strings any more: the sponsor providers and
their offers are gone from the migration chain and the locale files, so the
artifact has zero hits for the sponsor names, coupon code, survey link and
affiliate tag.
