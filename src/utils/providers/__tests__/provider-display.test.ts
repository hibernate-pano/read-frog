import type { ProviderConfig } from "@/types/config/provider"
import { describe, expect, it } from "vitest"
import { LLM_PROVIDER_TYPES } from "@/types/config/provider"
import { PROVIDER_ITEMS } from "@/utils/constants/providers"
import {
  getProviderLogo,
  getProviderName,
  isProviderSelectorOptionDisabled,
} from "@/utils/providers/provider-display"

const OWN_ENDPOINT: ProviderConfig = {
  id: "local-1",
  name: "My endpoint",
  enabled: true,
  provider: "openai-compatible",
  baseURL: "https://api.example.com/v1",
  model: { model: "use-custom-model", isCustomModel: true, customModel: "my-model" },
}

const DISABLED_ENDPOINT: ProviderConfig = { ...OWN_ENDPOINT, id: "local-2", enabled: false }

// Every provider in this build is the reader's own, so a menu row is nothing
// but the provider's own name, logo and switch — there is no hosted model list
// to consult and no plan that could make one unavailable.
describe("provider display", () => {
  it("shows the name the reader saved", () => {
    expect(getProviderName(OWN_ENDPOINT)).toBe("My endpoint")
  })

  it("shows the logo of the provider kind", () => {
    expect(getProviderLogo(OWN_ENDPOINT, "light")).toBe(
      PROVIDER_ITEMS["openai-compatible"].logo("light"),
    )
  })

  // The provider menu and the translation hub's card read the same table, so
  // both are covered here. Every logo must be a file the extension bundle
  // owns: an http(s) URL is a network request the reader never asked for.
  it("draws every provider's menu logo from the extension bundle", () => {
    for (const type of LLM_PROVIDER_TYPES) {
      const provider: ProviderConfig = { ...OWN_ENDPOINT, provider: type }
      for (const theme of ["light", "dark"] as const) {
        const logo = getProviderLogo(provider, theme)
        expect(logo).toBe(PROVIDER_ITEMS[type].logo(theme))
        expect(logo).not.toMatch(/^(?:https?:)?\/\//i)
      }
    }
  })

  it("greys out a provider the reader switched off", () => {
    expect(isProviderSelectorOptionDisabled(OWN_ENDPOINT)).toBe(false)
    expect(isProviderSelectorOptionDisabled(DISABLED_ENDPOINT)).toBe(true)
  })
})
