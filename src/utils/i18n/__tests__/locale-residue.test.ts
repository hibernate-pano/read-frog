import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const LOCALE_FILES = ["en", "zh-CN"] as const

function readLocale(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../../locales/${name}.yml`, import.meta.url)),
    "utf8",
  )
}

/**
 * Strings that must never ship again: the sponsor offers the upstream product
 * carried, and the endpoints and survey links tied to them. A built artifact is
 * scanned separately; this guard catches a key before it is compiled in.
 */
const FORBIDDEN_IN_LOCALES: Array<[label: string, pattern: RegExp]> = [
  ["ifapi", /ifapi/i],
  ["jalapeno", /jalapeno/i],
  ["READFROG coupon code", /READFROG/],
  ["tally.so survey", /tally\.so/i],
  ["readfrog.app link", /readfrog\.app/i],
  ["readfrog affiliate tag", /aff=readfrog/i],
  ["sponsor key", /sponsor/i],
  ["uninstall survey key", /uninstallSurveyUrl/],
]

describe("locale files", () => {
  it.each(LOCALE_FILES)("%s.yml carries none of the removed sponsor strings", (name) => {
    const text = readLocale(name)

    for (const [label, pattern] of FORBIDDEN_IN_LOCALES) {
      expect(text, `${name}.yml still contains ${label}`).not.toMatch(pattern)
    }
  })

  it.each(LOCALE_FILES)("%s.yml still defines the manifest copy keys", (name) => {
    const text = readLocale(name)

    for (const key of ["name", "extName", "extDescription"]) {
      expect(text, `${name}.yml is missing ${key}`).toMatch(new RegExp(`^${key}:`, "m"))
    }
  })
})
