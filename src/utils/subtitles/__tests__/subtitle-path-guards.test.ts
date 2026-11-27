import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

/**
 * Machine-checked guards on what the subtitle path is allowed to do.
 *
 * Two things are pinned here, both from ADR-004 ("M1's grouped path does not
 * cache"):
 *
 * 1. Nothing on the subtitle path reads or writes `translationCache`. The
 *    webpage path does, and that is fine; a subtitle translation going through
 *    the same table would be a stage-two feature nobody decided to build, and it
 *    would be invisible in a test suite that only exercises behaviour.
 * 2. `buildSubtitleGroupCacheKey` — the key stage two will use — has no caller
 *    outside its own test. The module is kept, deliberately uncalled, as the
 *    stage-two contract; a call site appearing means someone wired the cache up
 *    without the rest of the decision.
 *
 * These are source scans, so they are only as good as the file list below. That
 * list is spelled out rather than inferred, and a test asserts it still names
 * real files: a scan that silently matched nothing would pass forever.
 */

/**
 * This file, which necessarily names both things it searches for. Any source
 * scan has to leave itself out; it is excluded here by name rather than by a
 * broad "skip tests" rule, so a real violation hiding in another test is still
 * caught.
 */
const THIS_FILE = "src/utils/subtitles/__tests__/subtitle-path-guards.test.ts"

/**
 * What "the subtitle path" means here.
 *
 * Everything that runs only because the reader turned subtitle translation on:
 * the shared subtitle utilities, the subtitle content script, and the
 * background and model-call modules that exist to serve it.
 *
 * `src/utils/host/translate/api/ai-group.ts` is in scope because only the
 * grouped subtitle path calls it: a cache use there would be a subtitle-path
 * decision just as much as one in `group-translator.ts`.
 *
 * Deliberately NOT in scope:
 * - `src/entrypoints/background/page-translation.ts` — the webpage path, the one
 *   place that legitimately caches translations today.
 * - `src/utils/db/dexie/app-db.ts` and `src/entrypoints/background/db-cleanup.ts`
 *   — the table's schema and its cleanup, both shared with the webpage path.
 * - `src/entrypoints/background/translation-queues.ts` and
 *   `translation-context-summary.ts` — shared by both paths, so a cache use in
 *   one of them would not be a subtitle-path decision.
 * - `src/utils/prompts/**` — prompt builders for both paths.
 */
const SUBTITLE_PATH_DIRS = ["src/utils/subtitles", "src/entrypoints/subtitles.content"]

/** The group model call: only the grouped subtitle path reaches it. */
const AI_GROUP_FILE = "src/utils/host/translate/api/ai-group.ts"

const SUBTITLE_PATH_FILES = [
  "src/entrypoints/background/subtitles-translation.ts",
  "src/entrypoints/background/ai-segmentation.ts",
  "src/entrypoints/background/video-summary.ts",
  AI_GROUP_FILE,
]

/** Where the (deliberately uncalled) group cache key lives. */
const CACHE_KEY_MODULE = "src/utils/subtitles/processor/cache-key.ts"

/** The one file allowed to call it: its own unit test. */
const CACHE_KEY_TEST = "src/utils/subtitles/processor/__tests__/cache-key.test.ts"

const CACHE_KEY_SYMBOL = "buildSubtitleGroupCacheKey"

const SOURCE_FILE = /\.(?:ts|tsx)$/

/** Every `.ts`/`.tsx` file under `dir`, as repo-relative paths. */
function sourceFilesUnder(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(path.resolve(dir), { withFileTypes: true })) {
    const child = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      found.push(...sourceFilesUnder(child))
    } else if (SOURCE_FILE.test(entry.name)) {
      found.push(child)
    }
  }
  return found
}

function read(file: string): string {
  return readFileSync(path.resolve(file), "utf8")
}

const subtitlePathFiles = [
  ...SUBTITLE_PATH_DIRS.flatMap((dir) => sourceFilesUnder(dir)),
  ...SUBTITLE_PATH_FILES,
].filter((file) => file !== THIS_FILE)

/** Every `.ts`/`.tsx` file in the extension's source, tests included. */
const allSourceFiles = sourceFilesUnder("src").filter((file) => file !== THIS_FILE)

/**
 * Whether `source` calls `name`.
 *
 * Line-based, and comment lines are skipped: a doc comment that merely *names*
 * the symbol — `src/utils/prompts/subtitles.ts` does exactly that — is not a
 * call site. Every comment line in this repo starts with one of the markers
 * below, so this stays a plain readable rule instead of a parser.
 */
function callsSymbol(source: string, name: string): boolean {
  const call = new RegExp(`\\b${name}\\s*\\(`)
  return source.split("\n").some((line) => {
    const trimmed = line.trim()
    if (trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*"))
      return false
    return call.test(line)
  })
}

/** Which of `files` carry `needle`; `source` is injectable so a positive control can plant one. */
function filesMentioning(
  files: readonly string[],
  needle: string,
  source: (file: string) => string = read,
): string[] {
  return files.filter((file) => source(file).includes(needle))
}

/** Whether `source` imports from a module whose path ends in `moduleName`. */
function importsModule(source: string, moduleName: string): boolean {
  const from = new RegExp(`\\bfrom\\s+["'][^"']*/${moduleName}["']`)
  // A dynamic `import("...")` pulls in the same module, so it counts too:
  // checking only `from` clauses would let the dependency through unseen.
  const dynamic = new RegExp(`\\bimport\\s*\\(\\s*["'][^"']*/${moduleName}["']\\s*\\)`)
  return from.test(source) || dynamic.test(source)
}

describe("the subtitle path does not cache translations (ADR-004)", () => {
  it("scans a real set of files", () => {
    // Without this, a broken walk would make every guard below vacuously green.
    expect(subtitlePathFiles.length).toBeGreaterThan(100)
    expect(subtitlePathFiles).toContain("src/utils/subtitles/processor/group-translator.ts")
    expect(subtitlePathFiles).toContain("src/utils/subtitles/processor/group-reconcile.ts")
    expect(subtitlePathFiles).toContain("src/entrypoints/background/subtitles-translation.ts")
    expect(subtitlePathFiles).toContain("src/entrypoints/background/ai-segmentation.ts")
    expect(subtitlePathFiles).toContain("src/entrypoints/background/video-summary.ts")
    expect(subtitlePathFiles).toContain(AI_GROUP_FILE)
    expect(subtitlePathFiles).toContain(
      "src/entrypoints/subtitles.content/translation-coordinator.ts",
    )
  })

  it("mentions translationCache in none of them", () => {
    expect(filesMentioning(subtitlePathFiles, "translationCache")).toEqual([])
  })

  it("would see a cache use if there were one: the webpage path still has one", () => {
    // The positive control for the scan above. `page-translation.ts` is out of
    // scope precisely because it is where translations ARE cached; if this ever
    // stops being true, the guard above is no longer checking anything real.
    expect(read("src/entrypoints/background/page-translation.ts")).toContain("translationCache")
  })

  it("would see a cache use in the group model call too", () => {
    // Positive control for the newly scanned file: a violation planted in its
    // slot must be named by the same scan. An empty result would mean the file
    // is not in the set and the guard has a hole exactly there.
    const offenders = filesMentioning(subtitlePathFiles, "translationCache", (file) =>
      file === AI_GROUP_FILE ? "await translationCache.get(key)" : read(file),
    )

    expect(offenders).toEqual([AI_GROUP_FILE])
  })
})

describe("the group cache key has no caller yet", () => {
  it("is exported from the module the guard names", () => {
    expect(read(CACHE_KEY_MODULE)).toContain(`export function ${CACHE_KEY_SYMBOL}(`)
  })

  it("is called by nothing but its own unit test", () => {
    const callSites = allSourceFiles
      .filter((file) => file !== CACHE_KEY_MODULE && file !== CACHE_KEY_TEST)
      .filter((file) => callsSymbol(read(file), CACHE_KEY_SYMBOL))

    expect(callSites).toEqual([])
  })

  it("is imported by nothing but its own unit test", () => {
    // Imports are checked too, so this does not depend on the call pattern
    // above: reaching the key from anywhere means wiring the cache up.
    const importers = allSourceFiles
      .filter((file) => file !== CACHE_KEY_MODULE && file !== CACHE_KEY_TEST)
      .filter((file) => importsModule(read(file), "cache-key"))

    expect(importers).toEqual([])
  })

  it("counts a dynamic import() as an import, not only a from clause", () => {
    // Positive control for the import scan: a dependency reached through
    // `await import("...")` is the same wiring-up, and checking only `from`
    // clauses would let it pass unseen.
    const fromClause = `import { buildSubtitleGroupCacheKey } from "@/utils/subtitles/processor/cache-key"`
    const dynamicImport = `const m = await import("@/utils/subtitles/processor/cache-key")`
    const unrelated = `import { takeBatch } from "@/utils/subtitles/processor/group-batch"`

    expect(importsModule(fromClause, "cache-key")).toBe(true)
    expect(importsModule(dynamicImport, "cache-key")).toBe(true)
    expect(importsModule(unrelated, "cache-key")).toBe(false)
  })

  it("is still tested, so the module is not dead code nobody dares touch", () => {
    expect(callsSymbol(read(CACHE_KEY_TEST), CACHE_KEY_SYMBOL)).toBe(true)
  })

  it("does not read the symbol as called when a comment only names it", () => {
    // `src/utils/prompts/subtitles.ts` names the symbol in a doc comment today
    // ("It is part of the group cache key (`buildSubtitleGroupCacheKey`)"). The
    // sample is spelled out rather than read from that file so this guard does
    // not depend on another module's wording.
    const sample = [
      "/**",
      " * It is part of the group cache key (`buildSubtitleGroupCacheKey`), so an edit",
      " * here invalidates the answers the old wording produced.",
      " */",
      'export const SUBTITLE_GROUP_PROMPT_VERSION = "v1"',
    ].join("\n")

    expect(sample).toContain(CACHE_KEY_SYMBOL)
    expect(callsSymbol(sample, CACHE_KEY_SYMBOL)).toBe(false)

    // ...while a real call on a code line is still seen.
    expect(
      callsSymbol(`${sample}\nconst key = buildSubtitleGroupCacheKey(input)`, CACHE_KEY_SYMBOL),
    ).toBe(true)
  })
})
