import type { ProviderConfig, ProvidersConfig } from "@/types/config/provider"
import type { FeatureKey } from "@/utils/constants/feature-providers"
import {
  isAPIProviderConfig,
  isLLMProviderConfig,
  isTranslateProviderConfig,
} from "@/types/config/provider"

export type ProviderCapability = FeatureKey | "languageDetection"
type ProviderConfigPredicate<T extends ProviderConfig = ProviderConfig> = (
  provider: ProviderConfig,
) => provider is T

export interface LocalProviderRef<T extends ProviderConfig = ProviderConfig> {
  kind: "local"
  config: T
  id: string
  name: string
}

/**
 * A provider the user configured themselves. There is no hosted variant: this
 * build talks to no Read Frog server, so every provider is a local one, with
 * the user's own base URL and key.
 */
export type ResolvedProviderRef<T extends ProviderConfig = ProviderConfig> = LocalProviderRef<T>

/**
 * Whether a configured provider may serve anything right now: the user has it
 * switched on, and it is a kind this build can talk to. Both resolvers decide
 * through this, so "usable" cannot drift between them.
 */
export function isProviderResolvable(providerConfig: ProviderConfig): boolean {
  return providerConfig.enabled && isLLMProviderConfig(providerConfig)
}

export type ProviderUnavailableReason = "missing" | "disabled" | "incompatible"

/**
 * Why a stored provider id resolves to nothing, or null when it resolves.
 *
 * "disabled" is its own answer rather than a kind of missing: the provider is
 * still there and its references are intact, so the fix is to switch it back
 * on, not to configure a new one.
 */
export function getProviderUnavailableReason(
  providersConfig: ProvidersConfig,
  providerId: string,
): ProviderUnavailableReason | null {
  const providerConfig = providersConfig.find((provider) => provider.id === providerId)
  if (!providerConfig) {
    return "missing"
  }
  if (!providerConfig.enabled) {
    return "disabled"
  }
  if (!isLLMProviderConfig(providerConfig)) {
    return "incompatible"
  }
  return null
}

export type ProviderKeyUnavailableReason = "missingApiKey"

/**
 * Whether a provider's endpoint lives on this machine.
 *
 * A loopback endpoint needs no API key: there is no account to authenticate to.
 * The guard below already allows Ollama for that reason, by provider type; this
 * states the same rule by address, so an OpenAI-compatible local gateway is
 * allowed without widening anything for a remote provider.
 *
 * Exact hostnames only — a suffix match would accept `127.0.0.1.evil.com` — and
 * a missing or unparseable URL fails closed, keeping the old "no key" warning.
 */
function isLoopbackBaseURL(baseURL?: string): boolean {
  if (!baseURL) return false

  let hostname: string
  try {
    hostname = new URL(baseURL).hostname
  } catch {
    return false
  }

  return (
    hostname === "localhost" ||
    // `URL.hostname` keeps the brackets of an IPv6 literal.
    hostname === "[::1]" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)
  )
}

/**
 * Why a configured provider cannot authenticate to its endpoint, or null when
 * it can: a keyless provider may only talk to this machine.
 *
 * One decision for every path that sends a translation request — page
 * translation and subtitles both ask this — so a fresh install cannot be
 * stopped on one path and reach the network on the other.
 */
export function getProviderKeyUnavailableReason(
  providerConfig: ProviderConfig,
): ProviderKeyUnavailableReason | null {
  if (
    isAPIProviderConfig(providerConfig) &&
    !providerConfig.apiKey?.trim() &&
    providerConfig.provider !== "ollama" &&
    !isLoopbackBaseURL(providerConfig.baseURL)
  ) {
    return "missingApiKey"
  }
  return null
}

const LOCAL_PROVIDER_CAPABILITY_PREDICATES = {
  pageTranslation: isTranslateProviderConfig,
  videoSubtitles: isTranslateProviderConfig,
  selectionTranslation: isTranslateProviderConfig,
  inputTranslation: isTranslateProviderConfig,
  languageDetection: isLLMProviderConfig,
} as const satisfies Record<ProviderCapability, ProviderConfigPredicate>

export type ProviderConfigForCapability<C extends ProviderCapability> =
  (typeof LOCAL_PROVIDER_CAPABILITY_PREDICATES)[C] extends ProviderConfigPredicate<infer T>
    ? T
    : never

export type ProviderRefForCapability<C extends ProviderCapability> = ResolvedProviderRef<
  ProviderConfigForCapability<C>
>

export type SelectionTranslationProviderRef = ProviderRefForCapability<"selectionTranslation">

export function getLocalProviderPredicateForCapability<C extends ProviderCapability>(
  capability: C,
): ProviderConfigPredicate<ProviderConfigForCapability<C>> {
  return LOCAL_PROVIDER_CAPABILITY_PREDICATES[capability] as ProviderConfigPredicate<
    ProviderConfigForCapability<C>
  >
}

export function isLocalProviderConfigCompatibleWithCapability<C extends ProviderCapability>(
  capability: C,
  providerConfig: ProviderConfig,
): providerConfig is ProviderConfigForCapability<C> {
  return getLocalProviderPredicateForCapability(capability)(providerConfig)
}

/**
 * Whether a stored provider id can serve a capability. Only the user's own
 * providers exist in this build, so a capability is served by an enabled
 * provider of the right kind.
 */
export function doesProviderSupportsCapability(
  capability: ProviderCapability,
  providersConfig: ProvidersConfig,
  providerId: string,
  options: { requireEnable?: boolean } = {},
): boolean {
  const providerConfig = providersConfig.find((provider) => provider.id === providerId)
  if (!providerConfig) {
    return false
  }
  return (
    (!options.requireEnable || providerConfig.enabled) &&
    isLocalProviderConfigCompatibleWithCapability(capability, providerConfig)
  )
}

export function getProviderIdsForCapability(
  capability: ProviderCapability,
  providersConfig: ProvidersConfig,
  options: { requireEnable?: boolean } = {},
): string[] {
  return providersConfig
    .filter(
      (provider) =>
        (!options.requireEnable || provider.enabled) &&
        isLocalProviderConfigCompatibleWithCapability(capability, provider),
    )
    .map((provider) => provider.id)
}

/**
 * The options a provider menu offers: the user's own, enabled, of the right
 * kind for the capability.
 */
export function getSelectableProvidersForCapability(
  capability: ProviderCapability,
  providersConfig: ProvidersConfig,
  selectedProviderIds: Iterable<string> = [],
): ProviderConfig[] {
  const selected = new Set(selectedProviderIds)
  return providersConfig.filter(
    (provider) =>
      provider.enabled &&
      isLocalProviderConfigCompatibleWithCapability(capability, provider) &&
      (selected.size === 0 || selected.has(provider.id)),
  )
}

/**
 * Resolution never depends on a model list: a stored id resolves to the
 * provider the user configured and has enabled, or to nothing. A provider the
 * user switched off is not a candidate — its references stay stored, but no
 * request may go out through it (see ADR-005).
 */
export function resolveProviderRefForCapability<C extends ProviderCapability>(
  capability: C,
  providersConfig: ProvidersConfig,
  providerId: string,
): ProviderRefForCapability<C> | null {
  const providerConfig = providersConfig.find((provider) => provider.id === providerId)
  if (!providerConfig || !isProviderResolvable(providerConfig)) {
    return null
  }
  if (!isLocalProviderConfigCompatibleWithCapability(capability, providerConfig)) {
    return null
  }

  return {
    kind: "local",
    config: providerConfig,
    id: providerConfig.id,
    name: providerConfig.name,
  }
}
