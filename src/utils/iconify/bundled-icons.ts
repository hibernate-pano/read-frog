import { addIcon } from "@iconify/react/offline"

/**
 * Every Iconify icon the extension renders, shipped with it.
 *
 * `<Icon>` comes from `@iconify/react/offline`, which has no API client:
 * an icon that is not registered here renders as nothing instead of being
 * fetched from a CDN. `bundled-icons.test.ts` scans the UI for `<Icon
 * icon="...">` literals and fails when one is missing from this file.
 */

export const ANNOTATION_ICON = "streamline-color:pen-tool-flat"

// Streamline Color, by Streamline (https://github.com/webalys-hq/streamline-vectors),
// CC BY 4.0, as distributed by Iconify.
const PEN_TOOL_FLAT_BODY =
  '<g fill="none"><path fill="#8fbffa" d="M1.381 5.254L.107 13.32a.5.5 0 0 0 .572.572l8.067-1.274a1 1 0 0 0 .838-.877L10 8L6 4l-3.742.416a1 1 0 0 0-.877.838"/><path fill="#2859c5" fill-rule="evenodd" d="M1.05 13.834L4 10.884l.308.308a.625.625 0 1 0 .884-.884l-1.5-1.5a.625.625 0 1 0-.884.884l.308.308l-2.95 2.95l-.059.37a.5.5 0 0 0 .572.573z" clip-rule="evenodd"/><path fill="#2859c5" d="M8.308.922L6 4l4 4l3.078-2.308a1 1 0 0 0 .107-1.507L9.815.815a1 1 0 0 0-1.507.107"/></g>'

// Tabler Icons, MIT License, Copyright (c) 2020-2026 Paweł Kuna
// https://github.com/tabler/tabler-icons — via @iconify-json/tabler 1.2.47
const TABLER_ICON_BODIES: Record<string, string> = {
  "tabler:alert-circle": `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m9-4v4m0 4h.01"/>`,
  "tabler:arrows-exchange": `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 10h14l-4-4m0 8H3l4 4"/>`,
  "tabler:chevron-down": `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m6 9l6 6l6-6"/>`,
  "tabler:chevron-up": `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m6 15l6-6l6 6"/>`,
  "tabler:chevrons-down": `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m7 7l5 5l5-5M7 13l5 5l5-5"/>`,
  "tabler:chevrons-up": `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m7 11l5-5l5 5M7 17l5-5l5 5"/>`,
  "tabler:copy": `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M7 9.667A2.667 2.667 0 0 1 9.667 7h8.666A2.667 2.667 0 0 1 21 9.667v8.666A2.667 2.667 0 0 1 18.333 21H9.667A2.667 2.667 0 0 1 7 18.333z"/><path d="M4.012 16.737A2 2 0 0 1 3 15V5c0-1.1.9-2 2-2h10c.75 0 1.158.385 1.5 1"/></g>`,
  "tabler:help": `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0m9 5v.01"/><path d="M12 13.5a1.5 1.5 0 0 1 1-1.5a2.6 2.6 0 1 0-3-4"/></g>`,
  "tabler:language-off": `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="m12 20l2.463-5.541m1.228-2.764L16 11l.8 1.8M18 18h-5.1M8.747 8.748C8.087 11.582 6.211 13 4 13m0-6.629h2.371"/><path d="M5 9c0 2.144 2.252 3.908 6 4M3 3l18 18"/></g>`,
  "tabler:loader-2": `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3a9 9 0 1 0 9 9"/>`,
  "tabler:message-2": `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 9h8m-8 4h6m-5 5H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-3l-3 3z"/>`,
  "tabler:plug-x": `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M13.55 17.733a5.806 5.806 0 0 1 -7.356 -4.052a5.81 5.81 0 0 1 1.537 -5.627l2.054 -2.054l7.165 7.165"/><path d="M4 20l3.5 -3.5"/><path d="M15 4l-3.5 3.5"/><path d="M20 9l-3.5 3.5"/><path d="M16 16l4 4"/><path d="M20 16l-4 4"/></g>`,
  "tabler:refresh": `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 11A8.1 8.1 0 0 0 4.5 9M4 5v4h4m-4 4a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"/>`,
  "tabler:x": `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 6L6 18M6 6l12 12"/>`,
  "tabler:book-2": `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M19 4v16H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><path d="M19 16H7a2 2 0 0 0-2 2M9 8h6"/></g>`,
  "tabler:cards": `<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m3.604 7.197l7.138-3.109a.96.96 0 0 1 1.27.527l4.924 11.902a1 1 0 0 1-.514 1.304L9.285 20.93a.96.96 0 0 1-1.271-.527L3.09 8.5a1 1 0 0 1 .514-1.304zM15 4h1a1 1 0 0 1 1 1v3.5M20 6q.396.168.768.315a1 1 0 0 1 .53 1.311L19 13"/>`,
}

// Remix Icon, Apache License 2.0, https://github.com/Remix-Design/RemixIcon
// — via @iconify-json/ri 1.2.10
const REMIX_ICON_BODIES: Record<string, string> = {
  "ri:translate": `<path fill="currentColor" d="M5 15v2a2 2 0 0 0 1.85 1.994L7 19h3v2H7a4 4 0 0 1-4-4v-2zm13-5l4.4 11h-2.155l-1.201-3h-4.09l-1.199 3h-2.154L16 10zm-1 2.885L15.753 16h2.492zM8 2v2h4v7H8v3H6v-3H2V4h4V2zm9 1a4 4 0 0 1 4 4v2h-2V7a2 2 0 0 0-2-2h-3V3zM6 6H4v3h2zm4 0H8v3h2z"/>`,
}

/** Every name registered by `registerBundledIcons`, for the coverage test. */
export const BUNDLED_ICON_NAMES = [
  ANNOTATION_ICON,
  ...Object.keys(TABLER_ICON_BODIES),
  ...Object.keys(REMIX_ICON_BODIES),
]

let registered = false

export function registerBundledIcons() {
  if (registered) return
  registered = true

  addIcon(ANNOTATION_ICON, { body: PEN_TOOL_FLAT_BODY, width: 14, height: 14 })
  for (const [name, body] of Object.entries(TABLER_ICON_BODIES)) {
    addIcon(name, { body, width: 24, height: 24 })
  }
  for (const [name, body] of Object.entries(REMIX_ICON_BODIES)) {
    addIcon(name, { body, width: 24, height: 24 })
  }
}
