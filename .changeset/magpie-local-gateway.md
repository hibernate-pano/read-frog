---
"@read-frog/extension": minor
---

feat(providers): add the MAGPIE local gateway preset and load its models

The settings page now offers MAGPIE's local gateway as a one-click preset. It
is a prefilled OpenAI-compatible provider pointing at
`http://127.0.0.1:3425/v1`, needs no API key, and is never part of the fresh
default config. The provider row can load the gateway's `GET /v1/models` list
— routing groups such as `auto/…` included — and pick a model from it; when the
gateway is unreachable the field stays editable by hand. Requests go through
the background because the gateway sends no CORS headers, and the provider's
test button shows the gateway's error message verbatim.

Page translation also accepts a provider at a loopback address without an API
key, since a local gateway has no account to authenticate to. The exemption
matches only the exact hosts `localhost`, `[::1]` and `127.0.0.0/8`; every
remote provider keeps requiring a key.
