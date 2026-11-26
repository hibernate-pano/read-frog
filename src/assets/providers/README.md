# Provider logos

`anthropic-{light,dark}.svg`, `google-{light,dark}.svg` and
`ollama-{light,dark}.svg` are vendored from
[`@lobehub/icons-static-svg`](https://github.com/lobehub/lobe-icons) v1.106.0,
MIT License, Copyright (c) 2023 LobeHub. The only change is `fill`: the
package's `fill="currentColor"` is replaced by `#000` (`light`) and `#fff`
(`dark`), because `ProviderIcon` renders through `<img>`/canvas where
`currentColor` cannot inherit from the page.

The other files here are the extension's own or come from the sources noted in
their git history. Keeping these logos in the repository is deliberate: the
extension must not reach a CDN to draw a provider row.
