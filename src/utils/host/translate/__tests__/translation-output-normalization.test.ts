import type { ProviderConfig } from "@/types/config/provider"
import { describe, expect, it } from "vitest"
import { normalizeTranslationOutput } from "../translation-output-normalization"

// Every provider in this build is an LLM answering with plain text, so the
// output is used exactly as it came back — nothing is HTML-decoded.
const PROVIDERS = [
  "openai-compatible",
  "anthropic",
  "google",
  "ollama",
] as const satisfies readonly ProviderConfig["provider"][]

function outputOf(provider: (typeof PROVIDERS)[number], text: string): string {
  return normalizeTranslationOutput({ provider }, text)
}

describe("normalizeTranslationOutput", () => {
  it.each(PROVIDERS)("keeps %s output exactly as the model wrote it", (provider) => {
    expect(outputOf(provider, "L'Iran")).toBe("L'Iran")
    expect(outputOf(provider, `"Dichiarazione"`)).toBe(`"Dichiarazione"`)
    expect(outputOf(provider, "AT&T")).toBe("AT&T")
  })

  it.each(PROVIDERS)("does not read entity-looking text as markup for %s", (provider) => {
    // A model may well translate a sentence about HTML entities. Decoding it
    // would put a different sentence on the page than the one it wrote.
    expect(outputOf(provider, "&amp;")).toBe("&amp;")
    expect(outputOf(provider, "&#39;")).toBe("&#39;")
    expect(outputOf(provider, "&lt;span&gt;")).toBe("&lt;span&gt;")
    expect(outputOf(provider, "&amp;amp;")).toBe("&amp;amp;")
  })

  it.each(PROVIDERS)("leaves real tags and query strings alone for %s", (provider) => {
    expect(outputOf(provider, "<span>L'Iran</span>")).toBe("<span>L'Iran</span>")
    expect(outputOf(provider, "?page=1&copy=true")).toBe("?page=1&copy=true")
  })
})
