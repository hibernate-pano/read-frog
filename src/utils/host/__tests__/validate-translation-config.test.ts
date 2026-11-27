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

/** The default OpenAI-compatible provider, moved to `baseURL`. */
function configWithBaseURL(baseURL: string, apiKey?: string): ValidationConfig {
  const providerId = DEFAULT_CONFIG.pageTranslation.providerId
  const providersConfig = DEFAULT_CONFIG.providersConfig.map((provider) =>
    provider.id === providerId ? { ...provider, baseURL, apiKey } : provider,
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

  it("still warns when the key is only whitespace", () => {
    // Spaces pass a truthiness check but are not a key: only `trim` keeps them
    // from reaching the network.
    const config = configWith(DEFAULT_CONFIG.pageTranslation.providerId, "   ")

    expect(validateTranslationConfigAndToast(config)).toBe(false)
    expect(toastAdd).toHaveBeenCalledTimes(1)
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

// A loopback endpoint has no account to authenticate to, so an empty key is not
// a missing key there. The exemption is decided by the baseURL, exactly, and
// only for literal loopback hosts: everything else keeps the old warning.
describe("validateTranslationConfigAndToast loopback exemption", () => {
  beforeEach(() => {
    toastAdd.mockReset()
  })

  it("allows the local gateway preset's address with an empty key", () => {
    const config = configWithBaseURL("http://127.0.0.1:3425/v1")

    expect(validateTranslationConfigAndToast(config)).toBe(true)
    expect(toastAdd).not.toHaveBeenCalled()
  })

  it("allows localhost with an empty key", () => {
    const config = configWithBaseURL("http://localhost:11434/v1")

    expect(validateTranslationConfigAndToast(config)).toBe(true)
    expect(toastAdd).not.toHaveBeenCalled()
  })

  it("allows the IPv6 loopback with an empty key", () => {
    // `URL.hostname` keeps the brackets of an IPv6 literal.
    const config = configWithBaseURL("http://[::1]:3425/v1")

    expect(validateTranslationConfigAndToast(config)).toBe(true)
    expect(toastAdd).not.toHaveBeenCalled()
  })

  it("still warns for a remote endpoint with an empty key", () => {
    const config = configWithBaseURL("https://api.deepseek.com/v1")

    expect(validateTranslationConfigAndToast(config)).toBe(false)
    expect(toastAdd).toHaveBeenCalledTimes(1)
    expect(toastAdd).toHaveBeenCalledWith({ type: "error", title: "noAPIKeyConfig.warning" })
  })

  it("does not mistake a hostname that merely starts with a loopback address", () => {
    // A suffix or prefix match would read this as loopback and send a keyless
    // request to a remote host.
    const config = configWithBaseURL("http://127.0.0.1.evil.com/v1")

    expect(validateTranslationConfigAndToast(config)).toBe(false)
    expect(toastAdd).toHaveBeenCalledWith({ type: "error", title: "noAPIKeyConfig.warning" })
  })

  it("does not mistake a hostname that merely ends with localhost", () => {
    const config = configWithBaseURL("http://localhost.example.com/v1")

    expect(validateTranslationConfigAndToast(config)).toBe(false)
    expect(toastAdd).toHaveBeenCalledWith({ type: "error", title: "noAPIKeyConfig.warning" })
  })

  it("fails closed on an unparseable baseURL", () => {
    const config = configWithBaseURL("not a url")

    expect(validateTranslationConfigAndToast(config)).toBe(false)
    expect(toastAdd).toHaveBeenCalledWith({ type: "error", title: "noAPIKeyConfig.warning" })
  })

  it("leaves a loopback provider with a key working as before", () => {
    const config = configWithBaseURL("http://127.0.0.1:3425/v1", API_KEY)

    expect(validateTranslationConfigAndToast(config)).toBe(true)
    expect(toastAdd).not.toHaveBeenCalled()
  })
})
