---
"@read-frog/extension": patch
---

fix(options): expose the master switches, the interface language and every provider picker

Page translation and the selection toolbar each had a stored master switch that
every feature entry point already honoured, but nothing in the settings page could
change either one: once off, the shortcut, the floating button and the context menu
went silent with no way back. Both switches are now on the page, the selection
toolbar's translate action shows greyed out while the toolbar is off, and its
provider picker — like input translation's — exists at all for the first time.

The interface language had the same gap in the other direction: `uiLanguage` is
read by every content runtime but neither the options page nor the popup applied
it, so a reader on an English browser could not reach the Chinese UI at all. Both
pages now initialise from the stored value and follow a change immediately.

A provider that is switched off is no longer shown as a blank picker: the option
reads "Name (off)" and a line underneath says the features using it cannot
translate. Subtitle failures for a missing or non-promptable provider now use the
same translated wording instead of an English string. Finally, a settings write
that fails says so and says the value was restored, instead of snapping back in
silence.
