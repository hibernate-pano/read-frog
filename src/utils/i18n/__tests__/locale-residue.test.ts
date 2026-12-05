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

/**
 * Lines of the YAML block under `key` at exactly `indent` spaces, found by
 * indentation alone so this file does not need a YAML parser in the Vitest
 * environment.
 */
function readSection(lines: string[], key: string, indent = 0): string[] | null {
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const lineIndent = line.length - line.trimStart().length
    if (lineIndent !== indent || !trimmed.startsWith(`${key}:`)) continue

    const block: string[] = []
    for (const next of lines.slice(index + 1)) {
      const nextTrimmed = next.trim()
      if (!nextTrimmed) {
        block.push(next)
        continue
      }
      if (next.length - next.trimStart().length <= lineIndent) break
      block.push(next)
    }
    return block
  }
  return null
}

function readValue(lines: string[], key: string): string | undefined {
  const pattern = new RegExp(`^\\s*${key}:\\s*(.*)$`)
  for (const line of lines) {
    const match = pattern.exec(line)
    if (match) return match[1]!.trim()
  }
  return undefined
}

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

  it.each(LOCALE_FILES)("%s.yml defines the subtitle error and loading keys", (name) => {
    const lines = readLocale(name).split("\n")
    const subtitles = readSection(lines, "subtitles")
    expect(subtitles).not.toBeNull()

    const state = readSection(subtitles!, "state", 2)
    const errors = readSection(subtitles!, "errors", 2)
    expect(state).not.toBeNull()
    expect(errors).not.toBeNull()

    const loading = readValue(state!, "loading")
    expect(loading).toBeTruthy()
    expect(readValue(errors!, "noTranslationCameBack")).toBeTruthy()
    // W2-11 moved this state off the upstream product name.
    expect(loading).not.toContain("Read Frog")
  })
})
