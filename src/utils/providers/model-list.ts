import type { LLMProviderConfig } from "@/types/config/provider"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { getProviderHeadersWithOverride } from "./headers"
import { getProviderModelsURL } from "./models-url"

/** Error bodies are shown to the reader, not kept as evidence: cap what is echoed. */
const ERROR_BODY_LIMIT = 2048

function truncateForDisplay(text: string, limit = ERROR_BODY_LIMIT): string {
  return text.length > limit
    ? `${text.slice(0, limit)}${i18n.t("optionsPage.providers.modelListTruncated")}`
    : text
}

/**
 * Read the model ids out of an OpenAI-compatible `GET /models` answer.
 *
 * The list is passed through as the endpoint returned it: no filtering by name
 * and no reordering. A local gateway may offer routing groups such as
 * `auto/deepseek-v4.1-flash` next to concrete models, and those ids are exactly
 * what a request must send back, so they are options like any other. Entries
 * without a non-empty string `id` are dropped, and duplicates collapse to their
 * first position.
 */
export function parseProviderModelList(body: string): string[] {
  let payload: unknown
  try {
    payload = JSON.parse(body)
  } catch {
    throw new Error(`Model list is not JSON: ${truncateForDisplay(body)}`)
  }

  const entries = (payload as { data?: unknown } | null)?.data
  if (!Array.isArray(entries)) {
    throw new Error(`Model list has no data array: ${truncateForDisplay(body)}`)
  }

  const ids: string[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    const id =
      typeof entry === "string"
        ? entry
        : typeof (entry as { id?: unknown } | null)?.id === "string"
          ? (entry as { id: string }).id
          : ""
    const trimmed = id.trim()
    if (!trimmed || seen.has(trimmed)) {
      continue
    }
    seen.add(trimmed)
    ids.push(trimmed)
  }
  return ids
}

/**
 * Headers for the model-list request: the provider's own, with the configured
 * key as a bearer token when there is one. An empty key adds nothing — a local
 * gateway that needs no key must not receive `Authorization: Bearer `.
 */
export function buildProviderModelListHeaders(
  providerConfig: LLMProviderConfig,
): [string, string][] {
  const headers: Record<string, string> = {
    ...getProviderHeadersWithOverride(providerConfig.provider, providerConfig.headers),
  }
  const hasAuthorization = Object.keys(headers).some(
    (name) => name.toLowerCase() === "authorization",
  )
  if (providerConfig.apiKey && !hasAuthorization) {
    headers.Authorization = `Bearer ${providerConfig.apiKey}`
  }
  return Object.entries(headers)
}

/**
 * Fetch the models an OpenAI-compatible endpoint offers.
 *
 * The request goes through the background's `backgroundFetch`, never a direct
 * `fetch` from the settings page: a local gateway sends no CORS headers, so the
 * browser would block the options page from reading the answer. The background
 * runs under the extension's host permissions, which already cover loopback.
 *
 * An HTTP failure is reported with the status line and the start of the
 * response body — the gateway's own message is the one that tells the reader
 * what to fix (a rate-limited model, a gateway that is not running) — cut at
 * 2 KB so a long HTML error page cannot flood the settings row.
 */
export async function fetchProviderModels(providerConfig: LLMProviderConfig): Promise<string[]> {
  if (providerConfig.provider !== "openai-compatible") {
    throw new Error("Only OpenAI-compatible providers expose a model list")
  }

  const response = await sendMessage("backgroundFetch", {
    url: getProviderModelsURL(providerConfig),
    method: "GET",
    headers: buildProviderModelListHeaders(providerConfig),
    credentials: "omit",
  })

  if (response.status < 200 || response.status >= 300) {
    const body = truncateForDisplay(response.body.trim())
    throw new Error(
      `HTTP ${response.status} ${response.statusText}${body ? `\n${body}` : ""}`.trim(),
    )
  }

  return parseProviderModelList(response.body)
}
