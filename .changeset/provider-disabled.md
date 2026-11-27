---
"@read-frog/extension": patch
---

fix(providers): stop resolving a provider the user has disabled

If you had switched off the provider a feature was using, that feature now
reports the service as disabled instead of silently sending requests to it.
The stored reference is kept, so switching the provider back on restores the
original choice.
