---
"@read-frog/extension": patch
---

fix(page-translation): restore translations the site froze into its own DOM

In "translation only" mode the translation is written into the site's own text
nodes. When the site re-rendered a region from an `innerHTML` snapshot, it
serialized that translation as its own content and the swap record died with
the replaced nodes, so turning translation off left the translated text on the
page with no way back.

A page-level registry now remembers each translated string (and translated
`title`/`alt`/`input value`) together with its original, and the shutdown path
restores any copy the site froze in place, matched by exact whole-string
equality and only when the number of copies on the page is exactly the number
written. Anything that cannot be restored safely — an ambiguous string, a copy
count that does not line up, or a translation shorter than 12 characters — is
left alone and reported once with a toast that suggests reloading the page.
Entries belong to the current route and are cleared on a same-document URL
change.
