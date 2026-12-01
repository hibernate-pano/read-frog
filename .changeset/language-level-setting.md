---
"@read-frog/extension": patch
---

feat(options): let the reader choose a language level

Translation prompts already read `config.language.level`, but the settings
page never wrote it, so every reader was stuck on the default. The
translation section now offers the schema's three levels — beginner,
intermediate and advanced — and the prompt picks the choice up on the next
translation.
