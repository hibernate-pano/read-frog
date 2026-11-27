import type { Config } from "@/types/config/config"
import type { SubtitleGroupItem } from "@/types/subtitles-group"
import type { SerializableProviderRef } from "@/utils/providers/provider-ref"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { DEFAULT_PROVIDER_CONFIG } from "@/utils/constants/providers"
import { translateSubtitleGroup } from "../group-translator"

/**
 * The tab-side half of a group request: what counts as answered, what gets asked
 * for again, and how many times.
 *
 * The requests are observed where they leave the tab, so these tests see exactly
 * what the background is told to translate — which is what makes "the re-ask
 * carries only the missing ids" checkable rather than inferred.
 */

const {
  sendMessageMock,
  onMessageMock,
  resolveGlossaryTermsMock,
  normalizePromptContextValueMock,
  getRandomUUIDMock,
} = vi.hoisted(() => ({
  sendMessageMock: vi.fn<(...args: any[]) => any>(),
  onMessageMock: vi.fn<(...args: any[]) => any>(),
  resolveGlossaryTermsMock: vi.fn<(...args: any[]) => any>(),
  normalizePromptContextValueMock: vi.fn<(value: unknown) => unknown>((value) => value),
  getRandomUUIDMock: vi.fn<() => string>(),
}))

vi.mock("@/utils/message", () => ({
  sendMessage: sendMessageMock,
  onMessage: onMessageMock,
}))

vi.mock("@/utils/glossary/active-matcher", () => ({
  resolveGlossaryTerms: resolveGlossaryTermsMock,
}))

// Pulls in the toast UI and the webpage prompt builders; not under test here.
vi.mock("@/utils/host/translate/translate-text", () => ({
  normalizePromptContextValue: normalizePromptContextValueMock,
}))

vi.mock("@/utils/crypto-polyfill", () => ({
  getRandomUUID: getRandomUUIDMock,
}))

/** One answer the fake background gives to one request. */
interface Answer {
  /** Items pushed while the group is still streaming, as the background does. */
  stream?: SubtitleGroupItem[]
  /** Items the request settles with. */
  final: SubtitleGroupItem[]
}

type AnswerPlan = (cues: readonly SubtitleGroupItem[], attempt: number) => Answer

/** The cues of every request the tab sent, in order. */
let requests: SubtitleGroupItem[][] = []
/** Everything handed to the caller's `onItems`, in order. */
let rendered: SubtitleGroupItem[] = []
let streamListener:
  | ((message: { data: { requestId: string; items: SubtitleGroupItem[] } }) => void)
  | null

const VIDEO_CONTEXT = {
  videoTitle: "A video",
  videoDescription: "A description",
  subtitlesTextContent: "the whole transcript",
  summary: "a summary",
}

function config(): Config {
  return DEFAULT_CONFIG
}

function providerRef(): SerializableProviderRef {
  return {
    kind: "local",
    config: { ...DEFAULT_PROVIDER_CONFIG["openai-compatible"], id: "openai", name: "OpenAI" },
  }
}

function cues(...ids: number[]): SubtitleGroupItem[] {
  return ids.map((id) => ({ id, text: `line ${id}` }))
}

/** A cue with exact source text, for the blank-source cases. */
function cueWithText(id: number, text: string): SubtitleGroupItem {
  return { id, text }
}

/** Answers every cue with `t:<text>`, unless the plan says otherwise. */
function answerEverything(): AnswerPlan {
  return (wanted) => ({ final: wanted.map((cue) => ({ id: cue.id, text: `t:${cue.text}` })) })
}

function installPlan(plan: AnswerPlan) {
  sendMessageMock.mockImplementation(
    async (_type: string, data: { requestId: string; cues: SubtitleGroupItem[] }) => {
      const attempt = requests.length
      requests.push(data.cues.map((cue) => ({ ...cue })))
      const answer = plan(data.cues, attempt)
      if (answer.stream)
        streamListener?.({ data: { requestId: data.requestId, items: answer.stream } })
      return answer.final
    },
  )
}

async function translate(wanted: SubtitleGroupItem[]): Promise<SubtitleGroupItem[]> {
  return await translateSubtitleGroup({
    cues: wanted,
    previousContext: [],
    videoContext: VIDEO_CONTEXT,
    config: config(),
    providerRef: providerRef(),
    onItems: (items) => rendered.push(...items),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  requests = []
  rendered = []
  streamListener = null
  let nextId = 0
  getRandomUUIDMock.mockImplementation(() => `request-${nextId++}`)
  resolveGlossaryTermsMock.mockResolvedValue({ terms: [], revision: 0 })
  onMessageMock.mockImplementation((type: string, listener: typeof streamListener) => {
    if (type === "subtitleGroupItems") streamListener = listener
  })
  installPlan(answerEverything())
})

describe("translateSubtitleGroup", () => {
  it("asks once when every cue comes back with text", async () => {
    const items = await translate(cues(1, 2, 3))

    expect(requests).toEqual([cues(1, 2, 3)])
    expect(items).toEqual([
      { id: 1, text: "t:line 1" },
      { id: 2, text: "t:line 2" },
      { id: 3, text: "t:line 3" },
    ])
  })

  it("asks again, for the blank cue only, when a model answers it with an empty string", async () => {
    // Cue 2 comes back as `""`. Counted as an answer it would render a blank
    // line and never be asked for again; it must stay missing instead.
    installPlan((wanted, attempt) => ({
      final: wanted
        .filter((cue) => !(cue.id === 2 && attempt === 0))
        .map((cue) => ({ id: cue.id, text: `t:${cue.text}` })),
    }))

    const items = await translate(cues(1, 2, 3))

    // Exactly two requests: the whole group, then cue 2 and nothing else.
    expect(requests).toEqual([cues(1, 2, 3), [cues(2)[0]]])
    // Every cue is answered in the end, and none of them blank.
    expect(items).toEqual([
      { id: 1, text: "t:line 1" },
      { id: 2, text: "t:line 2" },
      { id: 3, text: "t:line 3" },
    ])
  })

  it("counts an answer that is only spaces as missing too", async () => {
    installPlan((wanted) => ({
      final: wanted.map((cue) => ({ id: cue.id, text: cue.id === 2 ? "   " : `t:${cue.text}` })),
    }))

    const items = await translate(cues(1, 2, 3))

    // The re-ask happened, cue 2 came back blank again, and it is reported as
    // absent rather than as a blank translation.
    expect(requests).toEqual([cues(1, 2, 3), [cues(2)[0]]])
    expect(items).toEqual([
      { id: 1, text: "t:line 1" },
      { id: 3, text: "t:line 3" },
    ])
  })

  it("stops after two requests when the model keeps answering blank", async () => {
    // The bound that keeps a stubborn cue from spending the user's quota: the
    // re-ask is a single straight-line step, not a loop.
    installPlan((wanted) => ({
      final: wanted.map((cue) => ({ id: cue.id, text: cue.id === 2 ? "" : `t:${cue.text}` })),
    }))

    const items = await translate(cues(1, 2, 3))

    expect(requests).toHaveLength(2)
    expect(requests[1]).toEqual([cues(2)[0]])
    expect(items.map((item) => item.id)).toEqual([1, 3])
  })

  it("never re-sends an id that already came back with text", async () => {
    // Blank on cue 3, good on 1 and 2: the re-ask must not drag 1 and 2 along
    // just because one cue in the group failed.
    installPlan((wanted, attempt) => ({
      final: wanted
        .filter((cue) => !(cue.id === 3 && attempt === 0))
        .map((cue) => ({ id: cue.id, text: `t:${cue.text}` })),
    }))

    await translate(cues(1, 2, 3, 4))

    expect(requests).toHaveLength(2)
    expect(requests[1]).toEqual([cues(3)[0]])
  })

  it("does not hand a blank streamed item to the renderer or let it settle the cue", async () => {
    // Mid-stream the background pushes what it has parsed. A blank entry for
    // cue 2 is not an answer: it must not be rendered, must not stop the cue
    // from being asked for again, and must not shadow the real answer.
    installPlan((wanted, attempt) => {
      const answer = wanted.map((cue) => ({
        id: cue.id,
        text: cue.id === 2 && attempt === 0 ? "" : `t:${cue.text}`,
      }))
      return {
        // What the growing text looks like before the final parse.
        ...(attempt === 0 ? { stream: answer } : {}),
        final: attempt === 0 ? answer.filter((item) => item.id !== 2) : answer,
      }
    })

    const items = await translate(cues(1, 2, 3))

    expect(rendered).not.toContainEqual({ id: 2, text: "" })
    expect(requests[1]).toEqual([cues(2)[0]])
    expect(items).toEqual([
      { id: 1, text: "t:line 1" },
      { id: 2, text: "t:line 2" },
      { id: 3, text: "t:line 3" },
    ])
  })

  it("keeps a good streamed answer when a later blank entry repeats its id", async () => {
    // The same id can appear twice while the text grows; the blank repetition
    // must not take the settled line off the screen.
    installPlan((wanted) => ({
      stream: [
        { id: 1, text: "t:line 1" },
        { id: 1, text: "" },
        ...wanted.slice(1).map((cue) => ({ id: cue.id, text: `t:${cue.text}` })),
      ],
      final: wanted.map((cue) => ({ id: cue.id, text: `t:${cue.text}` })),
    }))

    const items = await translate(cues(1, 2))

    expect(rendered).toEqual([
      { id: 1, text: "t:line 1" },
      { id: 2, text: "t:line 2" },
    ])
    expect(items).toEqual([
      { id: 1, text: "t:line 1" },
      { id: 2, text: "t:line 2" },
    ])
    expect(requests).toHaveLength(1)
  })

  it("sends no request at all when every cue in the group has blank source text", async () => {
    // The VTT parser can produce cues with no text, and the coordinator does
    // not filter them out. Sending one only invites a blank answer, which
    // counts as missing and would keep the group asking again every few
    // seconds for a line that can never translate.
    const items = await translate([cueWithText(1, ""), cueWithText(2, "   ")])

    expect(sendMessageMock).not.toHaveBeenCalled()
    // Reported to the caller up front, so it settles them like any answer.
    expect(rendered).toEqual([
      { id: 1, text: "" },
      { id: 2, text: "" },
    ])
    // The return contract: answered by the model plus the cues that needed no
    // translation, in input order.
    expect(items).toEqual([
      { id: 1, text: "" },
      { id: 2, text: "" },
    ])
  })

  it("sends only the cues with text when blank and non-blank cues share a group", async () => {
    const items = await translate([
      cueWithText(1, ""),
      cueWithText(2, "line 2"),
      cueWithText(3, "   "),
      cueWithText(4, "line 4"),
    ])

    // One request, and the blank cues are not in it.
    expect(requests).toEqual([[cueWithText(2, "line 2"), cueWithText(4, "line 4")]])
    // The whole group still comes back, in input order: a blank source cue is
    // answered with its own emptiness.
    expect(items).toEqual([
      { id: 1, text: "" },
      { id: 2, text: "t:line 2" },
      { id: 3, text: "" },
      { id: 4, text: "t:line 4" },
    ])
  })

  it("never drags a blank-source cue into the re-ask", async () => {
    installPlan((wanted, attempt) => ({
      final: wanted
        .filter((cue) => !(cue.id === 2 && attempt === 0))
        .map((cue) => ({ id: cue.id, text: `t:${cue.text}` })),
    }))

    const items = await translate([cueWithText(1, ""), cueWithText(2, "line 2")])

    // Both requests carry cue 2 only: the pre-filled blank cue is already
    // answered, so it is not missing and cannot be re-sent.
    expect(requests).toEqual([[cueWithText(2, "line 2")], [cueWithText(2, "line 2")]])
    expect(items).toEqual([
      { id: 1, text: "" },
      { id: 2, text: "t:line 2" },
    ])
  })
})
