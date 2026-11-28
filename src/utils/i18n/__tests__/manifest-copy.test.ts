import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

function read(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8")
}

/** The unquoted value of a top-level key in a locale file. */
function topLevel(text: string, key: string): string {
  const match = text.match(new RegExp(`^${key}:\\s*(.+)$`, "m"))
  expect(match, `missing ${key}`).not.toBeNull()
  return match![1]!.trim().replace(/^"(.*)"$/, "$1")
}

const EN = read("../../../locales/en.yml")
const ZH = read("../../../locales/zh-CN.yml")
const WXT_CONFIG = read("../../../../wxt.config.ts")

describe("manifest copy", () => {
  it("is read from the locale files, not hardcoded in the manifest", () => {
    expect(WXT_CONFIG).toContain('name: "__MSG_extName__"')
    expect(WXT_CONFIG).toContain('description: "__MSG_extDescription__"')
  })

  it.each([
    ["en", EN],
    ["zh-CN", ZH],
  ])("%s.yml names the extension 陪读蛙 Lite", (_name, text) => {
    expect(topLevel(text, "name")).toBe("陪读蛙 Lite")
    expect(topLevel(text, "extName")).toBe("陪读蛙 Lite")
  })

  it("describes only the features this build has", () => {
    const en = topLevel(EN, "extDescription")
    const zh = topLevel(ZH, "extDescription")

    // Page translation, selection/input translation, video subtitles.
    expect(en).toMatch(/bilingual/i)
    expect(en).toMatch(/selection/i)
    expect(en).toMatch(/subtitles/i)
    expect(zh).toMatch(/双语/)
    expect(zh).toMatch(/划词/)
    expect(zh).toMatch(/字幕/)

    // Features that were removed, and store listings that do not exist.
    expect(en).not.toMatch(/flashcard|vocabulary|word list|chrome web store|edge add-ons/i)
    expect(zh).not.toMatch(/背单词|闪卡|应用商店|上架/)
  })
})
