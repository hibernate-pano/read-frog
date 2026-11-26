import { describe, expect, it } from "vitest"
import { LLM_PROVIDER_TYPES } from "@/types/config/provider"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import {
  getTranslationOnlyBlockedReason,
  providerSupportsTranslationOnlyMode,
} from "../translation-only-gate"

// `@/utils/i18n` is globally mocked to echo the key, so a reason's wording is
// unassertable here — only whether one is produced. The rendered sentence is
// verified in the browser.

describe("providerSupportsTranslationOnlyMode", () => {
  // The block list exists for machine-translation endpoints that answer in plain
  // text. This build has none: every provider is an endpoint the reader named
  // themselves, and all four kinds keep the markup they were handed.
  it("allows every provider kind this build ships", () => {
    for (const provider of LLM_PROVIDER_TYPES) {
      expect(providerSupportsTranslationOnlyMode(provider)).toBe(true)
    }
  })

  it("does not block an unknown provider name", () => {
    expect(providerSupportsTranslationOnlyMode("some-other-endpoint")).toBe(true)
  })
})

describe("getTranslationOnlyBlockedReason", () => {
  it("lets a fresh profile into translationOnly mode", () => {
    expect(getTranslationOnlyBlockedReason(DEFAULT_CONFIG)).toBeNull()
  })

  it("stays out of the way when the assigned provider no longer exists", () => {
    const config = {
      ...DEFAULT_CONFIG,
      pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, providerId: "deleted-provider" },
    }

    expect(getTranslationOnlyBlockedReason(config)).toBeNull()
  })
})
