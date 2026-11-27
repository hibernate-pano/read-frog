import type { ResolvedProviderRef } from "./provider-registry"
import type { Config } from "@/types/config/config"
import type { LLMProviderConfig, TranslateProviderConfig } from "@/types/config/provider"
import { isLLMProviderConfig } from "@/types/config/provider"
import { resolveProviderRefForCapability } from "./provider-registry"

/**
 * A provider flattened for structured-clone transport to the background.
 *
 * This build talks to no Read Frog server: every provider is one the user
 * configured themselves, so the ref is just the provider's config.
 */
export type SerializableProviderRef = { kind: "local"; config: TranslateProviderConfig }

/**
 * A ref that can be prompted for free-form text. Structural, not branded:
 * `LLMProviderConfig` is a real subtype of `TranslateProviderConfig`, so this
 * stays assignable to `SerializableProviderRef` — caches, transport and
 * `getProviderCacheIdentity` see no difference.
 *
 * Message payloads that prompt a model require this type, which turns
 * "forgot the promptability check" from a silent per-request failure into a
 * compile error at the sender: the only way to produce one is
 * `canProviderRefGenerateText` or a resolution that applied it.
 */
export type PromptableProviderRef = { kind: "local"; config: LLMProviderConfig }

/**
 * The provider page translation runs on in this document instead of the configured one, or
 * null to follow the config. Set for each page-translation run; see `PageTranslationManager`.
 */
let pageTranslationProviderIdOverride: string | null = null

export function setPageTranslationProviderIdOverride(providerId: string | null): void {
  pageTranslationProviderIdOverride = providerId
}

/** The provider page translation runs on: the override, or the configured one. */
export function getPageTranslationProviderId(config: Config): string {
  return pageTranslationProviderIdOverride ?? config.pageTranslation.providerId
}

export function resolvePageTranslationProvider(
  config: Config,
): ResolvedProviderRef<TranslateProviderConfig> {
  const providerId = getPageTranslationProviderId(config)
  const resolved = resolveProviderRefForCapability(
    "pageTranslation",
    config.providersConfig,
    providerId,
  )
  if (!resolved) {
    throw new Error(`No page translation provider for id "${providerId}"`)
  }
  return resolved
}

export function resolvePageTranslationProviderOrNull(
  config: Config,
): ResolvedProviderRef<TranslateProviderConfig> | null {
  try {
    return resolvePageTranslationProvider(config)
  } catch {
    return null
  }
}

/**
 * Cache identity for a provider.
 *
 * The provider's config is hashed, so a changed model or temperature
 * invalidates the entries filed under it — but the API key is left out. The
 * key is a secret that the user rotates without meaning to re-translate the
 * world, and putting it in the key would both leak it into every cache entry
 * and throw the cache away on every rotation. One helper so every cache
 * (page, subtitles, summaries, segmentation) keys the same way.
 *
 * `baseURL` is normalized by dropping trailing slashes before it enters the
 * identity: `http://127.0.0.1:3425/v1` and `.../v1/` are one endpoint, and a
 * preset that spells it one way must share a cache with a reader who typed the
 * other. Only the trailing slash is folded. `localhost` and `127.0.0.1` stay
 * different identities — nothing can tell reliably whether they are the same
 * service, and guessing would make two endpoints share answers. An empty
 * `apiKey` needs no special case: removing the key already leaves one identity
 * for no key, an empty key and a key.
 */
export function getProviderCacheIdentity(ref: SerializableProviderRef): string {
  const { apiKey: _apiKey, ...rest } = ref.config as { apiKey?: string } & Record<string, unknown>
  if (typeof rest.baseURL === "string") {
    rest.baseURL = rest.baseURL.replace(/\/+$/, "")
  }
  return JSON.stringify(rest)
}

/**
 * Whether this ref can be prompted for free-form text.
 *
 * Capability and promptability are not the same question. A feature's provider
 * list is capability-gated — `videoSubtitles` admits any translate provider —
 * but a summary is a generation, and Google, Microsoft and DeepLX have no model
 * to prompt. Without this, enqueueing a summary for a translate-only subtitles
 * provider is admitted to the queue and can only ever throw, after burning its
 * retries.
 */
export function canProviderRefGenerateText(
  ref: SerializableProviderRef,
): ref is PromptableProviderRef {
  return isLLMProviderConfig(ref.config)
}

/**
 * Pre-serialization twin of `canProviderRefGenerateText`: the same
 * promptability question, asked of the registry's resolved ref. Keep the pair
 * in sync.
 */
export function canResolvedProviderRefGenerateText(
  ref: ResolvedProviderRef,
): ref is ResolvedProviderRef<LLMProviderConfig> {
  return isLLMProviderConfig(ref.config)
}

/**
 * Flatten a resolved ref for transport to the background. There is no hosted
 * variant to serialize any more, so this is just the provider's own config.
 */
export function serializeProviderRef(
  ref: ResolvedProviderRef<TranslateProviderConfig>,
): SerializableProviderRef {
  return { kind: "local", config: ref.config }
}
