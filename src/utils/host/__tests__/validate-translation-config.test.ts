// @vitest-environment jsdom

import type { Config } from "@/types/config/config"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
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
})
