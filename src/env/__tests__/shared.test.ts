import { describe, expect, it } from "vitest"
import { z } from "zod"
import {
  createExtensionClientEnvSchema,
  isLocalPackagesEnabled,
  LOCAL_PACKAGES_DEDUPE,
  resolveExtensionEnv,
} from "../shared"

function parseClientEnv(rawEnv: Record<string, string | boolean | undefined>) {
  return z.object(createExtensionClientEnvSchema()).parse(resolveExtensionEnv(rawEnv))
}

describe("extension env resolution", () => {
  it("adds no defaults: the env is whatever the build was given", () => {
    // Nothing here may point a request at a hosted service, so there is
    // nothing to default — and no `.env` is needed to build.
    expect(resolveExtensionEnv({})).toEqual({})
    expect(
      resolveExtensionEnv({
        WXT_USE_LOCAL_PACKAGES: "false",
      }),
    ).toMatchObject({ WXT_USE_LOCAL_PACKAGES: "false" })
  })

  it("parses the client env surface, which is all optional", () => {
    expect(parseClientEnv({})).toEqual({})
    expect(
      parseClientEnv({
        WXT_USE_LOCAL_PACKAGES: "true",
        WXT_MONOREPO_PATH: "../read-frog",
        WXT_SKIP_ENV_VALIDATION: false,
      }),
    ).toEqual({
      WXT_USE_LOCAL_PACKAGES: true,
      WXT_MONOREPO_PATH: "../read-frog",
      WXT_SKIP_ENV_VALIDATION: false,
    })
  })

  it("rejects a value that is neither true nor false", () => {
    expect(() =>
      parseClientEnv({
        WXT_USE_LOCAL_PACKAGES: "yes",
      }),
    ).toThrowError(/Invalid/)
  })
})

describe("isLocalPackagesEnabled", () => {
  it("is off unless the build asked for local packages", () => {
    expect(isLocalPackagesEnabled({})).toBe(false)
    expect(isLocalPackagesEnabled({ WXT_USE_LOCAL_PACKAGES: "false" })).toBe(false)
    expect(isLocalPackagesEnabled({ WXT_USE_LOCAL_PACKAGES: true })).toBe(true)
    expect(isLocalPackagesEnabled({ WXT_USE_LOCAL_PACKAGES: "true" })).toBe(true)
  })

  it("rejects a value it cannot read instead of guessing", () => {
    expect(() => isLocalPackagesEnabled({ WXT_USE_LOCAL_PACKAGES: "yes" })).toThrowError(/Invalid/)
  })
})

describe("LOCAL_PACKAGES_DEDUPE", () => {
  it("covers the peer dependencies a second copy of which would break the bundle", () => {
    expect(LOCAL_PACKAGES_DEDUPE).toContain("react")
    expect(LOCAL_PACKAGES_DEDUPE).toContain("react-dom")
  })
})
