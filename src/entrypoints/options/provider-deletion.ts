import type { Config } from "@/types/config/config"
import type { FeatureKey } from "@/utils/constants/feature-providers"
import {
  computeLanguageDetectionFallbackAfterDeletion,
  computeProviderFallbacksAfterDeletion,
  findFeatureMissingProvider,
} from "@/utils/config/helpers"

/**
 * What deleting a provider would do to the config.
 *
 * The three answers come from the helpers that already existed for exactly this
 * (and were never wired to a UI): a deletion either leaves every feature with a
 * provider that can still run it — and then each affected feature is moved to
 * one — or it is refused because some feature would be left with nothing.
 */
export interface ProviderDeletionPlan {
  /** The first feature (or language detection) that would be left without one. */
  blockedBy: FeatureKey | "languageDetection" | null
  /** The provider each affected feature moves to. Empty when nothing changes. */
  featureRebinds: Partial<Record<FeatureKey, string>>
  /** The provider language detection moves to, when it used the deleted one. */
  languageDetectionRebind: string | null
}

export function planProviderDeletion(providerId: string, config: Config): ProviderDeletionPlan {
  const remaining = config.providersConfig.filter((provider) => provider.id !== providerId)
  const blockedBy = findFeatureMissingProvider(remaining, config)
  if (blockedBy !== null) {
    return { blockedBy, featureRebinds: {}, languageDetectionRebind: null }
  }

  return {
    blockedBy: null,
    featureRebinds: computeProviderFallbacksAfterDeletion(providerId, config, remaining),
    languageDetectionRebind:
      computeLanguageDetectionFallbackAfterDeletion(providerId, config, remaining) ?? null,
  }
}

/**
 * The config patch for a confirmed deletion: the row goes, and every feature
 * that pointed at it is moved to its fallback in the same write, so no stored
 * reference is ever left dangling between two writes.
 *
 * A deletion the plan refuses changes nothing.
 */
export function applyProviderDeletion(current: Config, providerId: string): Partial<Config> {
  const plan = planProviderDeletion(providerId, current)
  if (plan.blockedBy !== null) {
    return {}
  }

  const { featureRebinds: rebinds } = plan
  return {
    providersConfig: current.providersConfig.filter((provider) => provider.id !== providerId),
    ...(rebinds.pageTranslation && {
      pageTranslation: { ...current.pageTranslation, providerId: rebinds.pageTranslation },
    }),
    ...(rebinds.videoSubtitles && {
      videoSubtitles: { ...current.videoSubtitles, providerId: rebinds.videoSubtitles },
    }),
    ...(rebinds.inputTranslation && {
      inputTranslation: { ...current.inputTranslation, providerId: rebinds.inputTranslation },
    }),
    ...(rebinds.selectionTranslation && {
      selectionToolbar: {
        ...current.selectionToolbar,
        features: {
          ...current.selectionToolbar.features,
          translate: {
            ...current.selectionToolbar.features.translate,
            providerId: rebinds.selectionTranslation,
          },
        },
      },
    }),
    ...(plan.languageDetectionRebind && {
      languageDetection: {
        ...current.languageDetection,
        providerId: plan.languageDetectionRebind,
      },
    }),
  }
}
