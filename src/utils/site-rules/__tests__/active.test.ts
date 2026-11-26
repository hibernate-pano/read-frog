import { describe, expect, it } from "vitest"
import { getActiveBuiltInSiteRules } from "../active"
import { BUILT_IN_SITE_RULES } from "../built-in"

describe("active built-in site rules", () => {
  it("are the bundled rules, and stay the same array so it can key a memo", () => {
    expect(getActiveBuiltInSiteRules()).toBe(BUILT_IN_SITE_RULES)
    expect(getActiveBuiltInSiteRules()).toBe(getActiveBuiltInSiteRules())
  })

  it("ship with this build instead of being fetched", () => {
    // No remote document exists in this build, so an empty set would mean
    // no rule at all rather than "waiting for the first fetch".
    expect(getActiveBuiltInSiteRules().length).toBeGreaterThan(0)
  })
})
