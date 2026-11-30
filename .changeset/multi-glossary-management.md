---
"@read-frog/extension": patch
---

fix(options): let every glossary be switched, renamed and deleted

The settings page only ever read `glossaries[0]`: a second glossary could be
created elsewhere but never switched off, renamed or deleted there, so its on/off
value was decoration. The section now lists every glossary with its own switch, an
editable name, a delete button and a way to edit its terms; the terms area follows
the selected glossary, and a name field at the bottom creates a new one in the same
list. The first glossary is still created on first visit, but deleting the last one
no longer brings it back.
