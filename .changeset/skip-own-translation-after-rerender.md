---
"@read-frog/extension": patch
---

fix(page-translation): stop re-translating our own output after a site re-render

A site that rewrites a region with `innerHTML = innerHTML` serializes the
translations we swapped in, so the re-created nodes hold our translation as
their new source text. Short translations escaped the target-language check,
which refuses to detect languages on short input, and were translated again,
leaving the reader with content that is not a translation of anything on the
page. The page-level registry of what we wrote now answers that identity
question before the length and language filters, so our own text is never sent
back to the provider. Changing the target language, the provider, or a
custom prompt clears that registry.
