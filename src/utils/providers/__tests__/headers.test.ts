import { describe, expect, it } from "vitest"
import { getProviderHeadersWithOverride } from "../headers"

describe("provider headers", () => {
  it("sends the user's own headers for a provider with none forced", () => {
    expect(getProviderHeadersWithOverride("openai-compatible", { "X-Test": "1" })).toEqual({
      "X-Test": "1",
    })
  })

  it("sends nothing when a provider with none forced has no configured headers", () => {
    expect(getProviderHeadersWithOverride("openai-compatible", undefined)).toBeUndefined()
    expect(getProviderHeadersWithOverride("openai-compatible", {})).toBeUndefined()
  })

  it("filters empty and non-string header values", () => {
    expect(
      getProviderHeadersWithOverride("openai-compatible", {
        "X-Empty": "",
        "X-Count": 1,
        "X-Test": "1",
      }),
    ).toEqual({
      "X-Test": "1",
    })
  })

  describe("forced headers", () => {
    // Regression: this header used to be a config-time default, so adding any
    // header of your own dropped it — and Anthropic then refuses the request
    // outright.
    it("keeps Anthropic's browser-access header when the user adds their own", () => {
      expect(getProviderHeadersWithOverride("anthropic", { "X-Test": "1" })).toEqual({
        "X-Test": "1",
        "anthropic-dangerous-direct-browser-access": "true",
      })
    })

    it("sends Anthropic's browser-access header when the user has configured none", () => {
      expect(getProviderHeadersWithOverride("anthropic", undefined)).toEqual({
        "anthropic-dangerous-direct-browser-access": "true",
      })
    })

    it("survives a user override that clears every header", () => {
      expect(getProviderHeadersWithOverride("anthropic", {})).toEqual({
        "anthropic-dangerous-direct-browser-access": "true",
      })
    })

    it("wins over a user header of the same name", () => {
      expect(
        getProviderHeadersWithOverride("anthropic", {
          "anthropic-dangerous-direct-browser-access": "false",
        }),
      ).toEqual({
        "anthropic-dangerous-direct-browser-access": "true",
      })
    })
  })
})
