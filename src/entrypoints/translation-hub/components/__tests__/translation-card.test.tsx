// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { TranslationCard } from "@/entrypoints/translation-hub/components/translation-card"

const {
  anchoredToastAddMock,
  clipboardWriteMock,
  languageAtom,
  glossaryAtom,
  providersAtom,
  requestAtom,
  selectedProviderIdsAtom,
  executeTranslateMock,
  mutationFnState,
} = vi.hoisted(() => ({
  anchoredToastAddMock: vi.fn<(options: unknown) => void>(),
  clipboardWriteMock: vi.fn<(text: string) => void>(),
  languageAtom: {},
  glossaryAtom: {},
  providersAtom: {},
  requestAtom: {},
  selectedProviderIdsAtom: {},
  executeTranslateMock: vi.fn<(...args: unknown[]) => Promise<string>>(),
  mutationFnState: { current: null as null | ((request: unknown) => Promise<string | undefined>) },
}))

interface UseMutationMockShape {
  data: string | undefined
  variables?: { targetLanguage: string }
  isError: boolean
  isPending: boolean
  mutate: (request: unknown) => void
  error: Error | undefined
}

const useMutationMock = vi.hoisted(() => {
  const initial: UseMutationMockShape = {
    data: "Translated text",
    isError: false,
    isPending: false,
    mutate: vi.fn<(request: unknown) => void>(),
    error: undefined,
  }
  return { current: initial }
})

vi.mock("@tanstack/react-query", () => ({
  useMutation: (options: { mutationFn: (request: unknown) => Promise<string | undefined> }) => {
    mutationFnState.current = options.mutationFn
    return useMutationMock.current
  },
}))

vi.mock("jotai", () => ({
  useAtom: () => [["provider-1"], vi.fn<(value: unknown) => void>()],
  useAtomValue: (atom: object) => {
    if (atom === requestAtom) return null
    if (atom === languageAtom) return { level: "intermediate" }
    if (atom === glossaryAtom) return { enabled: false }
    if (atom === providersAtom) return []
    return undefined
  },
  useSetAtom: () => vi.fn<(value: unknown) => void>(),
}))

vi.mock("@/components/provider-icon", () => ({
  default: () => <span>Provider icon</span>,
}))

vi.mock("@/components/providers/theme-provider", () => ({
  useTheme: () => ({ theme: "light" }),
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  anchoredToastManager: { add: anchoredToastAddMock },
}))

vi.mock("@/utils/atoms/config", () => ({
  configFieldsAtomMap: {
    language: languageAtom,
    glossary: glossaryAtom,
    providersConfig: providersAtom,
  },
}))

const LOCAL_PROVIDER = {
  id: "provider-1",
  name: "OpenAI compatible",
  enabled: true,
  provider: "openai-compatible",
  baseURL: "https://api.example.com/v1",
  model: { model: "use-custom-model", isCustomModel: true, customModel: "my-model" },
}

vi.mock("@/utils/providers/provider-registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/providers/provider-registry")>()),
  resolveProviderRefForCapability: () => ({
    kind: "local",
    id: "provider-1",
    name: "OpenAI compatible",
    config: LOCAL_PROVIDER,
  }),
}))

vi.mock("@/utils/host/translate/execute-translate", () => ({
  executeTranslate: executeTranslateMock,
}))

vi.mock("@/utils/glossary/active-matcher", () => ({
  resolveGlossaryTerms: async () => ({ terms: [], revision: 0 }),
}))

vi.mock("@/utils/i18n", () => ({
  i18n: { t: (key: string) => key },
}))

vi.mock("@/entrypoints/translation-hub/atoms", () => ({
  selectedProviderIdsAtom,
  translateRequestAtom: requestAtom,
  translationCardExpandedStateAtom: {},
}))

describe("TranslationCard copy feedback", () => {
  beforeEach(() => {
    anchoredToastAddMock.mockReset()
    clipboardWriteMock.mockReset()
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardWriteMock },
    })
    useMutationMock.current = {
      data: "Translated text",
      isError: false,
      isPending: false,
      mutate: vi.fn<(request: unknown) => void>(),
      error: undefined,
    }
  })

  it("anchors provider-specific copy feedback to the copy button", () => {
    render(
      <TranslationCard
        providerId="provider-1"
        isExpanded
        onExpandedChange={vi.fn<(expanded: boolean) => void>()}
      />,
    )

    const copyButton = screen.getByTitle("translationHub.copyTranslation")
    fireEvent.click(copyButton)

    expect(clipboardWriteMock).toHaveBeenCalledWith("Translated text")
    expect(anchoredToastAddMock).toHaveBeenCalledWith({
      data: { tooltipStyle: true },
      id: "translation-copy-provider-1",
      positionerProps: { anchor: copyButton, sideOffset: 6 },
      title: "translationHub.copiedToClipboard",
    })
  })
})

describe("TranslationCard prompt snapshot", () => {
  beforeEach(() => {
    executeTranslateMock.mockReset()
  })

  it("passes the independent Hub prompt to local LLMs", async () => {
    executeTranslateMock.mockResolvedValueOnce("Local result")
    render(
      <TranslationCard
        providerId="provider-1"
        isExpanded
        onExpandedChange={vi.fn<(expanded: boolean) => void>()}
      />,
    )

    await mutationFnState.current!({
      inputText: "Hello",
      sourceLanguage: "eng",
      targetLanguage: "cmn",
      timestamp: 1,
      promptConfig: {
        promptId: "hub-custom",
        patterns: [
          {
            id: "hub-custom",
            name: "Hub custom",
            systemPrompt: "Hub system",
            prompt: "Hub prompt",
          },
        ],
      },
    })

    const resolver = executeTranslateMock.mock.calls[0]?.[3] as (
      language: string,
      input: string,
    ) => Promise<{ systemPrompt: string; prompt: string }>
    await expect(resolver("Chinese", "Hello")).resolves.toMatchObject({
      systemPrompt: "Hub system",
      prompt: "Hub prompt",
    })
  })
})

describe("TranslationCard translate providers", () => {
  beforeEach(() => {
    executeTranslateMock.mockReset()
  })

  // Typed newlines are meaningful, so every provider gets the same
  // line-break-preserving request.
  it("keeps the line breaks of typed text", async () => {
    executeTranslateMock.mockResolvedValueOnce("第一段。\n\n第二段。")
    render(
      <TranslationCard
        providerId="provider-1"
        isExpanded
        onExpandedChange={vi.fn<(expanded: boolean) => void>()}
      />,
    )

    const result = await mutationFnState.current!({
      inputText: "First paragraph.\n\nSecond paragraph.",
      sourceLanguage: "eng",
      targetLanguage: "cmn-Hant",
      timestamp: 1,
      promptConfig: { promptId: "default", patterns: [] },
    })

    expect(result).toBe("第一段。\n\n第二段。")
    expect(executeTranslateMock).toHaveBeenCalledWith(
      "First paragraph.\n\nSecond paragraph.",
      expect.objectContaining({ sourceCode: "eng", targetCode: "cmn-Hant" }),
      expect.objectContaining({ provider: "openai-compatible" }),
      expect.any(Function),
      expect.objectContaining({ preserveLineBreaks: true }),
    )
  })
})

describe("TranslationCard error display", () => {
  beforeEach(() => {
    useMutationMock.current = {
      data: undefined,
      isError: true,
      isPending: false,
      mutate: vi.fn<(request: unknown) => void>(),
      error: new Error(
        "upstream_429_rate_limit_exceeded_for_provider_openai_completions_with_a_very_long_unbroken_token_stream_that_overflows_the_card_boundary",
      ),
    }
  })

  it("renders long unbroken error messages with overflow-wrap so they stay inside the card", () => {
    render(
      <TranslationCard
        providerId="provider-1"
        isExpanded
        onExpandedChange={vi.fn<(expanded: boolean) => void>()}
      />,
    )

    const errorParagraph = screen.getByText(
      "upstream_429_rate_limit_exceeded_for_provider_openai_completions_with_a_very_long_unbroken_token_stream_that_overflows_the_card_boundary",
    )
    // break-words forces long unbreakable runs to wrap instead of overflowing
    expect(errorParagraph.className).toContain("break-words")
    // whitespace-pre-wrap preserves newlines in multi-line provider errors
    expect(errorParagraph.className).toContain("whitespace-pre-wrap")
  })
})
