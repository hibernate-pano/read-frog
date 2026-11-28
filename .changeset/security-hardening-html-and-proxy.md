---
"@read-frog/extension": patch
---

fix(security): sanitize provider HTML, tighten the page proxy and redact provider logs

Page translation no longer trusts the model's HTML. Every answer is sanitized
against an allowlist derived from the source run before it reaches the page:
elements the source did not have are unwrapped or dropped, a link the model
invents loses its destination, and the legacy positional fallback reattaches
source attributes only when the answer's tag sequence and href/src/id values
still match the source.

The background page proxy now sends no cookies unless the caller asks for them
by name, only proxies http(s) URLs, and checks the protocol before any cache
read. Provider error responses are redacted before logging: response bodies and
raw response headers no longer reach the log.

`@iconify/react` is declared as a runtime dependency, where the built artifact
uses it, instead of a devDependency.
