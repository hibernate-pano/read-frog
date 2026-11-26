import type { ProviderConfig } from "@/types/config/provider"
import { describe, expect, it } from "vitest"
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

  it("greys out a provider the reader switched off", () => {
    expect(isProviderSelectorOptionDisabled(OWN_ENDPOINT)).toBe(false)
    expect(isProviderSelectorOptionDisabled(DISABLED_ENDPOINT)).toBe(true)
  })
})
