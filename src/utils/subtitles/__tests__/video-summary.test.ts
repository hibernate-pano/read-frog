import type { SubtitlesFragment } from "../types"
import type { VideoSummaryProviderRef } from "../video-summary"
import type { TranslateProviderConfig } from "@/types/config/provider"
import { hashKey } from "@tanstack/react-query"
import { describe, expect, it } from "vitest"
import {
  buildTranscript,
  sampleTranscript,
  stripLeadingHeading,
  videoSummaryQueryKey,
} from "../video-summary"

function fragment(text: string): SubtitlesFragment {
  return { text, start: 0, end: 1000 }
}

describe("buildTranscript", () => {
  it("keeps one line per cue and drops blank ones", () => {
    expect(buildTranscript([fragment("first"), fragment("   "), fragment("second")])).toBe(
      "first\nsecond",
    )
  })

  it("strips zero-width characters", () => {
    expect(buildTranscript([fragment("a​b﻿")])).toBe("ab")
  })

  it("does not truncate long transcripts", () => {
    const long = Array.from({ length: 400 }, () => fragment("x".repeat(50)))

    expect(buildTranscript(long)).toHaveLength(400 * 50 + 399)
  })
})

describe("stripLeadingHeading", () => {
  it("removes a title the model added despite being told not to", () => {
    expect(stripLeadingHeading("## A Title\n\nThe body.")).toBe("The body.")
  })

  it("keeps headings the summary itself uses further down", () => {
    const summary = "Opening.\n\n## A section\nMore."

    expect(stripLeadingHeading(summary)).toBe(summary)
  })

  it("leaves an answer that opens with prose alone", () => {
    expect(stripLeadingHeading("Just prose.")).toBe("Just prose.")
  })
})

const BASE_CONFIG = {
  id: "my-provider",
  name: "My provider",
  enabled: true,
  provider: "openai-compatible",
  baseURL: "https://api.example.com/v1",
  model: { model: "use-custom-model", isCustomModel: true, customModel: "my-model" },
} as const satisfies TranslateProviderConfig

function localRef(patch: Partial<TranslateProviderConfig> = {}): VideoSummaryProviderRef {
  return {
    kind: "local",
    id: BASE_CONFIG.id,
    name: BASE_CONFIG.name,
    config: { ...BASE_CONFIG, ...patch } as TranslateProviderConfig,
  }
}

describe("videoSummaryQueryKey", () => {
  it("separates the cache per video, language and provider", () => {
    const ref = localRef()
    const base = videoSummaryQueryKey("video-1", "cmn", ref)

    expect(hashKey(base)).not.toBe(hashKey(videoSummaryQueryKey("video-2", "cmn", ref)))
    expect(hashKey(base)).not.toBe(hashKey(videoSummaryQueryKey("video-1", "eng", ref)))
    expect(hashKey(base)).not.toBe(
      hashKey(videoSummaryQueryKey("video-1", "cmn", localRef({ id: "another-provider" }))),
    )
    expect(hashKey(base)).toBe(hashKey(videoSummaryQueryKey("video-1", "cmn", localRef())))
  })

  it("separates a local provider edited under the same id", () => {
    const before = localRef()
    const after = localRef({
      model: { model: "use-custom-model", isCustomModel: true, customModel: "another-model" },
    })

    expect(hashKey(videoSummaryQueryKey("video-1", "cmn", before))).not.toBe(
      hashKey(videoSummaryQueryKey("video-1", "cmn", after)),
    )
  })

  it("gives a session with no provider its own key", () => {
    expect(hashKey(videoSummaryQueryKey("video-1", "cmn", null))).not.toBe(
      hashKey(videoSummaryQueryKey("video-1", "cmn", localRef())),
    )
  })

  it("hashes the same regardless of the order fields were written in", () => {
    const a = videoSummaryQueryKey("video-1", "cmn", localRef())
    const b = videoSummaryQueryKey("video-1", "cmn", {
      kind: "local",
      id: BASE_CONFIG.id,
      name: BASE_CONFIG.name,
      config: {
        model: BASE_CONFIG.model,
        baseURL: BASE_CONFIG.baseURL,
        provider: BASE_CONFIG.provider,
        enabled: BASE_CONFIG.enabled,
        name: BASE_CONFIG.name,
        id: BASE_CONFIG.id,
      },
    })

    expect(hashKey(a)).toBe(hashKey(b))
  })
})

describe("sampleTranscript", () => {
  const lines = (count: number) => Array.from({ length: count }, (_, i) => `line ${i}`)

  it("leaves a transcript that already fits untouched", () => {
    const transcript = "one\ntwo\nthree"

    expect(sampleTranscript(transcript, 100)).toBe(transcript)
  })

  it("stays inside the budget once the transcript exceeds it", () => {
    const transcript = lines(400).join("\n")

    expect(sampleTranscript(transcript, 500).length).toBeLessThanOrEqual(500)
  })

  it("reaches the end of the video rather than only its opening", () => {
    const transcript = lines(400).join("\n")
    const sampled = sampleTranscript(transcript, 500)

    expect(sampled).toContain("line 0")
    expect(sampled).toContain("line 200")
    expect(sampled).toContain("line 350")
  })

  it("keeps every sampled cue whole", () => {
    const transcript = lines(400).join("\n")
    const source = new Set(lines(400))

    for (const cue of sampleTranscript(transcript, 500).split("\n").filter(Boolean)) {
      expect(source.has(cue)).toBe(true)
    }
  })
})
