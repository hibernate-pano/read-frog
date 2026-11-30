---
"@read-frog/extension": patch
---

fix(options): providers can be renamed and deleted, and the popup says when there are none

A provider could only be switched off: there was no way to rename one or to remove
one at all, so a list built up from presets could never be cleaned up. Each row now
has an editable name (the id, which every feature's `providerId` points at, is left
alone) and a delete button. Deleting asks first and, in the same save, moves every
feature that used the row to a provider that can still run it, naming the features
and the provider in the confirmation and in the toast afterwards. The deletion is
refused when some feature would be left with no usable provider, and the button is
disabled when only one provider remains.

Because that makes an empty provider list reachable, the popup's own empty state is
finished: it now says no provider is configured and offers the way to the settings
page instead of rendering an empty box.
