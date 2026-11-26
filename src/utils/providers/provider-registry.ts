import type { ProviderConfig, ProvidersConfig } from "@/types/config/provider"
import type { FeatureKey } from "@/utils/constants/feature-providers"
import { isLLMProviderConfig, isTranslateProviderConfig } from "@/types/config/provider"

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
 * provider the user configured, or to nothing.
 */
export function resolveProviderRefForCapability<C extends ProviderCapability>(
  capability: C,
  providersConfig: ProvidersConfig,
  providerId: string,
): ProviderRefForCapability<C> | null {
  const providerConfig = providersConfig.find((provider) => provider.id === providerId)
  if (!providerConfig) {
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
