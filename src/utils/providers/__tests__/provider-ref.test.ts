import type { PromptableProviderRef } from "../provider-ref"
import type { ResolvedProviderRef } from "../provider-registry"
import type { TranslateProviderConfig } from "@/types/config/provider"
import { beforeEach, describe, expect, expectTypeOf, it } from "vitest"
import { configSchema } from "@/types/config/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import {
  canProviderRefGenerateText,
  canResolvedProviderRefGenerateText,
  getPageTranslationProviderId,
  getProviderCacheIdentity,
  resolvePageTranslationProvider,
  resolvePageTranslationProviderOrNull,
  serializeProviderRef,
  setPageTranslationProviderIdOverride,
} from "../provider-ref"

const LOCAL_PROVIDER: TranslateProviderConfig = {
  id: "local-1",
  name: "My endpoint",
  enabled: true,
  provider: "openai-compatible",
  baseURL: "https://api.example.com/v1",
  apiKey: "sk-secret",
  model: { model: "use-custom-model", isCustomModel: true, customModel: "my-model" },
}

const RESOLVED: ResolvedProviderRef<TranslateProviderConfig> = {
  kind: "local",
  config: LOCAL_PROVIDER,
  id: LOCAL_PROVIDER.id,
  name: LOCAL_PROVIDER.name,
}

describe("provider refs", () => {
  beforeEach(() => {
    setPageTranslationProviderIdOverride(null)
  })

  it("flattens a resolved ref to the provider's own config", () => {
    expect(serializeProviderRef(RESOLVED)).toEqual({ kind: "local", config: LOCAL_PROVIDER })
  })

  it("never puts the API key into a cache identity", () => {
    const identity = getProviderCacheIdentity({ kind: "local", config: LOCAL_PROVIDER })

    expect(identity).not.toContain("sk-secret")
    expect(identity).not.toContain("apiKey")
    expect(identity).toContain("my-model")
  })

  it("keeps one cache identity when the key is rotated", () => {
    const before = getProviderCacheIdentity({ kind: "local", config: LOCAL_PROVIDER })
    const after = getProviderCacheIdentity({
      kind: "local",
      config: { ...LOCAL_PROVIDER, apiKey: "sk-another" },
    })

    expect(after).toBe(before)
  })

  it("gives a changed model a different cache identity", () => {
    const before = getProviderCacheIdentity({ kind: "local", config: LOCAL_PROVIDER })
    const after = getProviderCacheIdentity({
      kind: "local",
      config: {
        ...LOCAL_PROVIDER,
        model: { model: "use-custom-model", isCustomModel: true, customModel: "another-model" },
      },
    })

    expect(after).not.toBe(before)
  })

  it("reports every local provider as promptable", () => {
    expect(canProviderRefGenerateText({ kind: "local", config: LOCAL_PROVIDER })).toBe(true)
    expect(canResolvedProviderRefGenerateText(RESOLVED)).toBe(true)
  })

  it("resolves the provider page translation is configured to run on", () => {
    const resolved = resolvePageTranslationProvider(DEFAULT_CONFIG)

    expect(resolved.kind).toBe("local")
    expect(resolved.id).toBe(DEFAULT_CONFIG.pageTranslation.providerId)
  })

  it("follows the override while one is set, and the config after it is cleared", () => {
    setPageTranslationProviderIdOverride("some-other-provider")

    expect(getPageTranslationProviderId(DEFAULT_CONFIG)).toBe("some-other-provider")

    setPageTranslationProviderIdOverride(null)

    expect(getPageTranslationProviderId(DEFAULT_CONFIG)).toBe(
      DEFAULT_CONFIG.pageTranslation.providerId,
    )
  })

  it("throws for a provider id nothing names, and says so without throwing otherwise", () => {
    setPageTranslationProviderIdOverride("no-such-provider")

    expect(() => resolvePageTranslationProvider(DEFAULT_CONFIG)).toThrow(/no-such-provider/)
    expect(resolvePageTranslationProviderOrNull(DEFAULT_CONFIG)).toBeNull()
  })

  it("reports a dangling configured id instead of borrowing another enabled provider", () => {
    const config = {
      ...DEFAULT_CONFIG,
      providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) => ({
        ...provider,
        enabled: true,
      })),
      pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: "provider-that-is-gone" },
    }

    // The document is still valid — references are a runtime question.
    expect(configSchema.safeParse(config).success).toBe(true)
    expect(getPageTranslationProviderId(config)).toBe("provider-that-is-gone")
    expect(() => resolvePageTranslationProvider(config)).toThrow(/provider-that-is-gone/)
    expect(resolvePageTranslationProviderOrNull(config)).toBeNull()
  })

  it("reports a disabled configured id instead of translating with it", () => {
    const configuredId = DEFAULT_CONFIG.pageTranslation.providerId
    const config = {
      ...DEFAULT_CONFIG,
      providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) =>
        provider.id === configuredId
          ? { ...provider, enabled: false }
          : { ...provider, enabled: true },
      ),
    }

    // Switching a provider off keeps the document legal and the reference
    // intact; only resolution refuses it, and it does not borrow another one.
    expect(configSchema.safeParse(config).success).toBe(true)
    expect(getPageTranslationProviderId(config)).toBe(configuredId)
    expect(() => resolvePageTranslationProvider(config)).toThrow(new RegExp(configuredId))
    expect(resolvePageTranslationProviderOrNull(config)).toBeNull()
  })

  it("still resolves the configured provider while it is enabled", () => {
    const configuredId = DEFAULT_CONFIG.pageTranslation.providerId
    const config = {
      ...DEFAULT_CONFIG,
      providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) =>
        provider.id === configuredId ? { ...provider, enabled: true } : provider,
      ),
    }

    expect(resolvePageTranslationProvider(config).id).toBe(configuredId)
  })

  it("resolves the same provider whether useOnlyMyKey is on or off", () => {
    const chosen = DEFAULT_CONFIG.providersConfig[1]!.id

    for (const enabled of [true, false]) {
      const config = {
        ...DEFAULT_CONFIG,
        useOnlyMyKey: { enabled },
        providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) => ({
          ...provider,
          enabled: true,
        })),
        pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: chosen },
      }

      expect(getPageTranslationProviderId(config)).toBe(chosen)
      expect(resolvePageTranslationProvider(config).id).toBe(chosen)
    }
  })

  it("pins the promptable overloads at the type level", () => {
    expectTypeOf(canProviderRefGenerateText).parameter(0).toEqualTypeOf<{
      kind: "local"
      config: TranslateProviderConfig
    }>()
    expectTypeOf(canProviderRefGenerateText).returns.toEqualTypeOf<boolean>()
    expectTypeOf(canProviderRefGenerateText).guards.toEqualTypeOf<PromptableProviderRef>()
  })
})

describe("provider cache identity (ADR-002)", () => {
  it("treats a trailing slash as the same endpoint, so a preset and a hand-typed URL share a bucket", () => {
    const withoutSlash = getProviderCacheIdentity({
      kind: "local",
      config: { ...LOCAL_PROVIDER, baseURL: "http://127.0.0.1:3425/v1" },
    })
    const withSlash = getProviderCacheIdentity({
      kind: "local",
      config: { ...LOCAL_PROVIDER, baseURL: "http://127.0.0.1:3425/v1/" },
    })

    expect(withSlash).toBe(withoutSlash)
  })

  it("keeps localhost and 127.0.0.1 as different endpoints", () => {
    const loopbackIp = getProviderCacheIdentity({
      kind: "local",
      config: { ...LOCAL_PROVIDER, baseURL: "http://127.0.0.1:3425/v1" },
    })
    const loopbackName = getProviderCacheIdentity({
      kind: "local",
      config: { ...LOCAL_PROVIDER, baseURL: "http://localhost:3425/v1" },
    })

    expect(loopbackName).not.toBe(loopbackIp)
  })

  it("gives an empty key the same identity as no key at all", () => {
    const noKey = getProviderCacheIdentity({
      kind: "local",
      config: { ...LOCAL_PROVIDER, apiKey: undefined },
    })
    const emptyKey = getProviderCacheIdentity({
      kind: "local",
      config: { ...LOCAL_PROVIDER, apiKey: "" },
    })

    expect(emptyKey).toBe(noKey)
  })
})
