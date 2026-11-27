// @vitest-environment jsdom

import type { Config } from "@/types/config/config"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { buildFreshDefaultConfig, DEFAULT_CONFIG } from "@/utils/constants/config"
import { validateTranslationConfigAndToast } from "@/utils/host/translate/translate-text"

const { toastAdd } = vi.hoisted(() => ({
  toastAdd: vi.fn<(options: unknown) => void>(),
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: { add: toastAdd },
}))

type ValidationConfig = Pick<Config, "providersConfig" | "pageTranslation" | "language">

const API_KEY = "sk-test"

function configWith(providerId: string, apiKey?: string): ValidationConfig {
  const providersConfig = DEFAULT_CONFIG.providersConfig.map((provider) =>
    provider.id === providerId ? { ...provider, apiKey } : provider,
  )
  return {
    providersConfig,
    pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId },
    language: DEFAULT_CONFIG.language,
  }
}

describe("validateTranslationConfigAndToast", () => {
  beforeEach(() => {
    toastAdd.mockReset()
  })

  // Returning false without a toast looks exactly like a translation that ran
  // and produced nothing. A stale per-feature provider id must say so.
  it("reports a provider that cannot be resolved instead of failing silently", () => {
    const config = configWith("provider-that-no-longer-exists")

    expect(validateTranslationConfigAndToast(config)).toBe(false)
    expect(toastAdd).toHaveBeenCalledTimes(1)
    expect(toastAdd).toHaveBeenCalledWith({
      type: "error",
      title: "translation.noProviderConfigured",
    })
  })

  it("does not borrow another enabled provider when the configured id is gone", () => {
    // Every other provider is usable; the configured one is not. Resolution must
    // report that instead of silently translating with a different provider.
    const config = {
      ...configWith("provider-that-no-longer-exists", API_KEY),
      providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) => ({
        ...provider,
        enabled: true,
        apiKey: API_KEY,
      })),
    }

    expect(validateTranslationConfigAndToast(config)).toBe(false)
    expect(toastAdd).toHaveBeenCalledTimes(1)
    expect(toastAdd).toHaveBeenCalledWith({
      type: "error",
      title: "translation.noProviderConfigured",
    })
  })

  it("reports a disabled provider as disabled and asks to enable it", () => {
    const providerId = DEFAULT_CONFIG.pageTranslation.providerId
    const config: ValidationConfig = {
      providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) =>
        provider.id === providerId
          ? { ...provider, enabled: false }
          : { ...provider, enabled: true, apiKey: API_KEY },
      ),
      pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId },
      language: DEFAULT_CONFIG.language,
    }

    // Its id is still stored, so the fix is to switch it back on — a different
    // message from "no provider is configured".
    expect(validateTranslationConfigAndToast(config)).toBe(false)
    expect(toastAdd).toHaveBeenCalledTimes(1)
    expect(toastAdd).toHaveBeenCalledWith({
      type: "error",
      title: "translation.providerDisabled",
    })
  })

  it("stays quiet when the provider resolves and has a key", () => {
    const config = configWith(DEFAULT_CONFIG.pageTranslation.providerId, API_KEY)

    expect(validateTranslationConfigAndToast(config)).toBe(true)
    expect(toastAdd).not.toHaveBeenCalled()
  })

  it("still warns when the resolved provider has no API key", () => {
    const config = configWith(DEFAULT_CONFIG.pageTranslation.providerId)

    expect(validateTranslationConfigAndToast(config)).toBe(false)
    expect(toastAdd).toHaveBeenCalledWith({ type: "error", title: "noAPIKeyConfig.warning" })
  })

  it("stops a fresh install with an explicit message before any request", () => {
    const fresh = buildFreshDefaultConfig()
    const config = {
      providersConfig: fresh.providersConfig,
      pageTranslation: fresh.pageTranslation,
      language: fresh.language,
    }

    // No provider is configured yet, so the caller returns before translating.
    expect(validateTranslationConfigAndToast(config)).toBe(false)
    expect(toastAdd).toHaveBeenCalledTimes(1)
    expect(toastAdd).toHaveBeenCalledWith({ type: "error", title: "noAPIKeyConfig.warning" })
  })

  it("reports an empty provider list as missing configuration", () => {
    // An empty `providersConfig` is a legal document (the user removed every
    // provider); running with it says so instead of resetting anything.
    const config = {
      providersConfig: [],
      pageTranslation: DEFAULT_CONFIG.pageTranslation,
      language: DEFAULT_CONFIG.language,
    }

    expect(validateTranslationConfigAndToast(config)).toBe(false)
    expect(toastAdd).toHaveBeenCalledWith({
      type: "error",
      title: "translation.noProviderConfigured",
    })
  })
})
