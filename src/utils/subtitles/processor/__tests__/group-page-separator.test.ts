import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { executeBatchTranslation } from "@/entrypoints/background/translation-queues"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { BATCH_SEPARATOR } from "@/utils/constants/prompt"
import { DEFAULT_PROVIDER_CONFIG } from "@/utils/constants/providers"
import { getSubtitleGroupPrompt } from "@/utils/prompts/subtitles"

/**
 * The line between the two translation protocols.
 *
 * The webpage path puts several paragraphs in one request, separated by a `%%`
 * line, and splits the answer back on the same separator. The grouped subtitle
 * path does something else entirely: it sends cues tagged with ids and gets a
 * JSON array back, so a dropped line is *named* rather than inferred from a
 * count. The two must not bleed into each other — the grouped rework touching
 * the webpage separator would silently break every paragraph translation.
 *
 * The separator's own behaviour is already covered where it lives
 * (`utils/request/__tests__/batch-separator-parsing.test.ts` for the split,
 * `batch-queue.test.ts` for the count check and its retries). What is pinned
 * here is only the boundary: the webpage request body still carries the
 * separator and still comes back aligned, and the grouped path never speaks it.
 */

const { executeTranslateMock } = vi.hoisted(() => ({
  executeTranslateMock: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/host/translate/execute-translate", () => ({
  executeTranslate: executeTranslateMock,
}))

const SEPARATED = `\n\n${BATCH_SEPARATOR}\n\n`

/**
 * This file, which has to name the separator to check for it. Excluded by exact
 * path rather than by skipping tests wholesale, so a `%%` leaking into any other
 * test on the grouped path is still caught.
 */
const THIS_FILE = "src/utils/subtitles/processor/__tests__/group-page-separator.test.ts"

const llmProvider = {
  ...DEFAULT_PROVIDER_CONFIG["openai-compatible"],
  id: "openai",
  name: "OpenAI",
}

function batchItem(text: string) {
  return {
    provider: llmProvider,
    text,
    langConfig: DEFAULT_CONFIG.language,
    hash: `hash-${text}`,
    scheduleAt: 0,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("the webpage batch path still goes through %%", () => {
  it("puts the separator between the segments it sends and splits the answer back into one per item", async () => {
    // A model doing what the webpage prompt asks: one translated segment per
    // input segment, separated the same way.
    executeTranslateMock.mockImplementation(async (text: string) =>
      text
        .split(SEPARATED)
        .map((segment) => `t:${segment}`)
        .join(SEPARATED),
    )

    const results = await executeBatchTranslation(
      [batchItem("alpha"), batchItem("beta"), batchItem("gamma")],
      async () => ({ systemPrompt: "sys", prompt: "p" }),
    )

    // One request, three segments, the separator still between them.
    expect(executeTranslateMock).toHaveBeenCalledTimes(1)
    const body = executeTranslateMock.mock.calls[0]![0] as string
    expect(body).toBe(["alpha", "beta", "gamma"].join(SEPARATED))
    expect(body.split(BATCH_SEPARATOR)).toHaveLength(3)

    // And the answer is still aligned: one translation per item, in order.
    expect(results).toEqual(["t:alpha", "t:beta", "t:gamma"])
  })
})

describe("the grouped subtitle path never speaks %%", () => {
  /**
   * The grouped translation protocol: the decision, the request that carries
   * it, the model call that answers it, and the content script that applies
   * the answers. The settings UI and the platform adapters are not part of the
   * protocol and are left out.
   */
  const GROUPED_PATH = [
    "src/utils/subtitles/processor",
    "src/entrypoints/subtitles.content",
    "src/entrypoints/background/subtitles-translation.ts",
    "src/utils/host/translate/api/ai-group.ts",
  ]

  function sourceFilesUnder(target: string): string[] {
    const found: string[] = []
    const entries = readdirSync(path.resolve(target), { withFileTypes: true })
    for (const entry of entries) {
      const child = path.join(target, entry.name)
      if (entry.isDirectory()) found.push(...sourceFilesUnder(child))
      else if (/\.(?:ts|tsx)$/.test(entry.name)) found.push(child)
    }
    return found
  }

  const files = GROUPED_PATH.flatMap((target) =>
    target.endsWith(".ts") ? [target] : sourceFilesUnder(target),
  ).filter((file) => file !== THIS_FILE)

  const readSource = (file: string) => readFileSync(path.resolve(file), "utf8")

  /** Which of `files` carry `needle`; `source` is injectable so a positive control can plant one. */
  function filesMentioning(
    targets: readonly string[],
    needle: string,
    source: (file: string) => string = readSource,
  ): string[] {
    return targets.filter((file) => source(file).includes(needle))
  }

  it("names a real set of protocol files", () => {
    expect(files).toContain("src/utils/subtitles/processor/group-translator.ts")
    expect(files).toContain("src/utils/subtitles/processor/group-reconcile.ts")
    expect(files).toContain("src/entrypoints/background/subtitles-translation.ts")
    expect(files).toContain("src/utils/host/translate/api/ai-group.ts")
    expect(files).toContain("src/entrypoints/subtitles.content/translation-coordinator.ts")
  })

  it("mentions the separator in none of them", () => {
    // The grouped path answers by cue id; a `%%` anywhere in it would mean the
    // two protocols had been mixed, and a paragraph's translation could land on
    // a subtitle line.
    expect(filesMentioning(files, BATCH_SEPARATOR)).toEqual([])
  })

  it("would catch the separator leaking into the subtitle content script", () => {
    // Positive control for the newly scanned directory: a leak planted in its
    // slot must be named by the same scan. An empty result would mean the
    // directory is not in the set and the guard has a hole exactly there.
    const offender = "src/entrypoints/subtitles.content/translation-coordinator.ts"
    const offenders = filesMentioning(files, BATCH_SEPARATOR, (file) =>
      file === offender ? `parts.join("${BATCH_SEPARATOR}")` : readSource(file),
    )

    expect(offenders).toEqual([offender])
  })

  it("asks for an id-keyed answer instead, so a dropped line can be named", () => {
    const { systemPrompt, prompt } = getSubtitleGroupPrompt({
      targetLangName: "English",
      cues: [
        { id: 1, text: "first line" },
        { id: 2, text: "second line" },
      ],
      previousContext: [],
    })

    // No separator anywhere in what the model is told...
    expect(systemPrompt).not.toContain(BATCH_SEPARATOR)
    expect(prompt).not.toContain(BATCH_SEPARATOR)

    // ...because the answer is a JSON array keyed by the cue ids that went out.
    expect(prompt).toContain("[1] first line")
    expect(prompt).toContain("[2] second line")
    expect(systemPrompt).toContain('"id"')
  })
})
