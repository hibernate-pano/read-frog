import { describe, expect, it } from "vitest"
import {
  extractSubtitleGroupEntries,
  isEmptyTranslation,
  reconcileSubtitleGroupItems,
} from "../group-reconcile"

const REQUESTED = new Set([1, 2, 3, 4, 5, 6])

describe("extractSubtitleGroupEntries", () => {
  it("reads a bare array", () => {
    expect(extractSubtitleGroupEntries([{ id: 1, text: "a" }])).toEqual([{ id: 1, text: "a" }])
  })

  it("reads an array wrapped in an object, as a json_object-only endpoint answers", () => {
    expect(extractSubtitleGroupEntries({ translations: [{ id: 1, text: "a" }] })).toEqual([
      { id: 1, text: "a" },
    ])
  })

  it("reads nothing out of a value that holds no list", () => {
    expect(extractSubtitleGroupEntries(undefined)).toEqual([])
    expect(extractSubtitleGroupEntries("not json")).toEqual([])
    expect(extractSubtitleGroupEntries({ translations: "nope" })).toEqual([])
  })
})

describe("isEmptyTranslation", () => {
  it("calls a blank answer empty and anything with a visible character not", () => {
    expect(isEmptyTranslation("")).toBe(true)
    expect(isEmptyTranslation(" ")).toBe(true)
    expect(isEmptyTranslation("\n\t\r ")).toBe(true)
    // Anything the reader could see counts, including one character that is
    // not a space — a line of punctuation is still a translation.
    expect(isEmptyTranslation("…")).toBe(false)
    expect(isEmptyTranslation(" a ")).toBe(false)
    expect(isEmptyTranslation("0")).toBe(false)
  })

  it("treats a value that is not text at all as empty", () => {
    expect(isEmptyTranslation(undefined)).toBe(true)
    expect(isEmptyTranslation(null)).toBe(true)
    expect(isEmptyTranslation(42)).toBe(true)
  })
})

describe("reconcileSubtitleGroupItems", () => {
  it("answers every cue the model returned", () => {
    const entries = [
      { id: 1, text: "one" },
      { id: 2, text: "two" },
    ]

    expect(reconcileSubtitleGroupItems(entries, new Set([1, 2]))).toEqual({
      fresh: [
        { id: 1, text: "one" },
        { id: 2, text: "two" },
      ],
      missing: [],
      extra: [],
      invalid: [],
    })
  })

  it("names the line the model dropped instead of shifting the rest onto it", () => {
    // The failure this guards: five answers for six cues, each read by position.
    // Line 3's translation lands on cue 4 and every line after is off by one.
    const entries = [
      { id: 1, text: "one" },
      { id: 2, text: "two" },
      { id: 4, text: "four" },
      { id: 5, text: "five" },
      { id: 6, text: "six" },
    ]

    const result = reconcileSubtitleGroupItems(entries, REQUESTED)

    expect(result.missing).toEqual([3])
    expect(result.fresh.map((item) => item.id)).toEqual([1, 2, 4, 5, 6])
  })

  it("drops an invented line without letting it stand in for a real one", () => {
    // The model answers the six cues but ends with a seventh id nobody sent.
    // Dropping it keeps the count from hiding a missing answer.
    const entries = [
      { id: 1, text: "one" },
      { id: 2, text: "two" },
      { id: 3, text: "three" },
      { id: 4, text: "four" },
      { id: 5, text: "five" },
      { id: 6, text: "six" },
      { id: 99, text: "made up" },
    ]

    const result = reconcileSubtitleGroupItems(entries, REQUESTED)

    expect(result.extra).toEqual([{ id: 99, text: "made up" }])
    expect(result.fresh).toHaveLength(6)
    expect(result.missing).toEqual([])
  })

  it("reports a replaced line as both a missing id and an extra one", () => {
    // Same number of entries, one id swapped: a count check would pass.
    const entries = [
      { id: 1, text: "one" },
      { id: 2, text: "two" },
      { id: 3, text: "three" },
      { id: 4, text: "four" },
      { id: 5, text: "five" },
      { id: 60, text: "six" },
    ]

    const result = reconcileSubtitleGroupItems(entries, REQUESTED)

    expect(result.missing).toEqual([6])
    expect(result.extra).toEqual([{ id: 60, text: "six" }])
  })

  it("keeps entries that are not an id-and-text pair out of the answer", () => {
    const result = reconcileSubtitleGroupItems(
      [
        { id: 1, text: "one" },
        { id: 2 },
        { id: "x", text: "not a number" },
        { id: 3, text: 42 },
        null,
        "junk",
      ],
      REQUESTED,
    )

    expect(result.fresh).toEqual([{ id: 1, text: "one" }])
    expect(result.invalid).toHaveLength(5)
    expect(result.missing).toEqual([2, 3, 4, 5, 6])
  })

  it("treats an answer with no text in it as missing, not as a translation", () => {
    // The failure this guards: a model answers `{"id":2,"text":""}` for cue 2.
    // Counted as an answer, cue 2 would render as a blank line and never be
    // asked for again — the reader loses that line with no trace of why.
    const result = reconcileSubtitleGroupItems(
      [
        { id: 1, text: "one" },
        { id: 2, text: "" },
      ],
      REQUESTED,
    )

    expect(result.fresh).toEqual([{ id: 1, text: "one" }])
    expect(result.missing).toEqual([2, 3, 4, 5, 6])
    // Not silently dropped: the entry itself is reported so it can be seen.
    expect(result.invalid).toEqual([{ id: 2, text: "" }])
  })

  it("treats an answer that is only spaces as missing too", () => {
    const result = reconcileSubtitleGroupItems(
      [
        { id: 1, text: "  " },
        { id: 2, text: "\n\t " },
      ],
      new Set([1, 2]),
    )

    expect(result.fresh).toEqual([])
    expect(result.missing).toEqual([1, 2])
    expect(result.invalid).toEqual([
      { id: 1, text: "  " },
      { id: 2, text: "\n\t " },
    ])
  })

  it("keeps an empty answer from taking back an id that already came back good", () => {
    // The growing text is parsed again on every chunk. A second, blank entry
    // for an id that already settled must not unsettle it: the good answer is
    // already rendered.
    const requested = new Set([1, 2])
    const first = reconcileSubtitleGroupItems([{ id: 1, text: "one" }], requested)
    expect(first.fresh).toEqual([{ id: 1, text: "one" }])

    const second = reconcileSubtitleGroupItems(
      [
        { id: 1, text: "one" },
        { id: 1, text: "" },
        { id: 2, text: "two" },
      ],
      requested,
      first.fresh,
    )

    expect(second.fresh).toEqual([{ id: 2, text: "two" }])
    expect(second.missing).toEqual([])
  })

  it("settles an id as soon as its answer has text, however many blank ones came first", () => {
    // What streaming actually looks like when a model is slow to fill a line:
    // the id stays open through the blank parses and settles once, with text.
    const requested = new Set([1, 2, 3])
    const settled: { id: number; text: string }[] = []
    const settledSizes: number[] = []
    const missingSizes: number[] = []

    const parses = [
      [{ id: 1, text: "" }],
      [
        { id: 1, text: "one" },
        { id: 2, text: "   " },
      ],
      [
        { id: 1, text: "one" },
        { id: 2, text: "two" },
        { id: 3, text: "three" },
      ],
    ]

    for (const received of parses) {
      const { fresh, missing } = reconcileSubtitleGroupItems(received, requested, settled)
      settled.push(...fresh)
      settledSizes.push(settled.length)
      missingSizes.push(missing.length)
    }

    // Settled only grows, missing only shrinks, and nothing blank got through.
    expect(settledSizes).toEqual([0, 1, 3])
    expect(missingSizes).toEqual([3, 2, 0])
    expect(settled).toEqual([
      { id: 1, text: "one" },
      { id: 2, text: "two" },
      { id: 3, text: "three" },
    ])
  })

  it("accepts a quoted id, as some endpoints send them", () => {
    expect(reconcileSubtitleGroupItems([{ id: "2", text: "two" }], REQUESTED).fresh).toEqual([
      { id: 2, text: "two" },
    ])
  })

  it("never settles one id twice when the growing text is parsed again", () => {
    // Mid-stream the whole array is parsed again on every chunk: the entries
    // already settled are still in the text, and must not be emitted again.
    const entries = [
      { id: 1, text: "one" },
      { id: 2, text: "two" },
      { id: 1, text: "one" },
      { id: 2, text: "two" },
      { id: 3, text: "three" },
    ]

    const result = reconcileSubtitleGroupItems(entries, new Set([1, 2, 3]))

    expect(result.fresh).toEqual([
      { id: 1, text: "one" },
      { id: 2, text: "two" },
      { id: 3, text: "three" },
    ])
    expect(result.missing).toEqual([])
  })

  it("settles lines as they stream in, never twice, and never out of order", () => {
    // The incremental contract behind design §4.3: the same answer is handed
    // over cut into k growing pieces, as a streaming parse sees it. Every piece
    // must settle what it can right away — not wait for the group to finish —
    // and the settled set must only grow.
    const answer = [
      { id: 1, text: "one" },
      { id: 2, text: "two" },
      { id: 3, text: "three" },
      { id: 4, text: "four" },
      { id: 5, text: "five" },
      { id: 6, text: "six" },
    ]
    const requested = new Set([1, 2, 3, 4, 5, 6])

    const emitted = new Set<number>()
    const emittedOrder: number[] = []
    const settledSizes: number[] = []
    const missingSizes: number[] = []

    for (let piece = 1; piece <= answer.length; piece++) {
      const receivedSoFar = answer.slice(0, piece)
      const { fresh, missing } = reconcileSubtitleGroupItems(receivedSoFar, requested)

      // What the caller renders is what it has not rendered yet.
      for (const item of fresh) {
        if (emitted.has(item.id)) continue
        emitted.add(item.id)
        emittedOrder.push(item.id)
      }
      settledSizes.push(fresh.length)
      missingSizes.push(missing.length)

      // The line just received is already on screen, before the group finishes.
      expect(emitted).toContain(answer[piece - 1]!.id)
    }

    // Settled only grows; missing only shrinks, down to nothing.
    expect(settledSizes).toEqual([1, 2, 3, 4, 5, 6])
    expect(missingSizes).toEqual([5, 4, 3, 2, 1, 0])
    // No id was rendered twice, and none was skipped.
    expect(emittedOrder).toEqual([1, 2, 3, 4, 5, 6])
  })

  it("takes what earlier calls settled as its baseline, so one id is new exactly once", () => {
    // What a streaming caller actually does: hand the next call what it has
    // already taken. Without this baseline `fresh` would repeat every line on
    // every chunk and the first line would be rendered over and over.
    const answer = [
      { id: 1, text: "one" },
      { id: 2, text: "two" },
      { id: 3, text: "three" },
    ]
    const requested = new Set([1, 2, 3])

    const first = reconcileSubtitleGroupItems(answer.slice(0, 1), requested)
    expect(first.fresh).toEqual([{ id: 1, text: "one" }])

    // Second parse: the text has grown by one line; the first is already out.
    const second = reconcileSubtitleGroupItems(answer.slice(0, 2), requested, first.fresh)
    expect(second.fresh).toEqual([{ id: 2, text: "two" }])
    expect(second.missing).toEqual([3])

    // Third parse: both earlier lines are already out.
    const third = reconcileSubtitleGroupItems(answer, requested, [...first.fresh, ...second.fresh])
    expect(third.fresh).toEqual([{ id: 3, text: "three" }])
    expect(third.missing).toEqual([])
  })
})
