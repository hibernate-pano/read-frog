import { describe, expect, it } from "vitest"
import { providerUnavailableMessage } from "../provider-unavailable-message"

describe("providerUnavailableMessage", () => {
  it("sends a missing key to the same fix the page path names", () => {
    expect(providerUnavailableMessage("missingApiKey")).toBe("noAPIKeyConfig.warning")
  })

  it("names a missing or non-promptable provider in the UI language", () => {
    expect(providerUnavailableMessage("none")).toBe("translation.noProviderConfigured")
    expect(providerUnavailableMessage("notPromptable")).toBe("subtitles.providerNotPromptable")
  })
})
