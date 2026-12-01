---
"@read-frog/extension": patch
---

fix(options): keep a glossary term with no wording in every target language

A term added to the glossary with an empty target was stored under whichever
language was selected at that moment, so switching the target language later
silently stopped it from firing. An empty target means "leave the original
text alone", which is true in every language; such a term is now stored as
applying to all languages, while a term with a written translation stays
under the language it was written for.
