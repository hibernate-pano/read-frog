import type { PromptableProviderRef } from "@/utils/providers/provider-ref"
import { franc } from "franc"
import { data as francData } from "franc/data.js"
import { expressions as francScripts } from "franc/expressions.js"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { captureLogs, logRecord } from "@/utils/logging/testing"

vi.mock("franc", () => ({
  franc: vi.fn<(...args: any[]) => any>(),
}))

const { getLocalConfigMock, sendMessageMock, toastAddMock } = vi.hoisted(() => ({
  toastAddMock: vi.fn<(...args: any[]) => any>(),
  getLocalConfigMock: vi.fn<(...args: any[]) => any>(),
  sendMessageMock: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: {
    add: (...args: unknown[]) => toastAddMock(...args),
    close: vi.fn<(...args: unknown[]) => void>(),
  },
}))

vi.mock("@/utils/message", () => ({
  sendMessage: (...args: unknown[]) => sendMessageMock(...args),
}))

vi.mock("@/utils/config/storage", () => ({
  getLocalConfig: getLocalConfigMock,
}))

const { detectLanguageWithSource } = await import("../language")

const mockFranc = vi.mocked(franc)

const LOCAL_REF: PromptableProviderRef = {
  kind: "local",
  config: {
    id: "openai-compatible-default",
    name: "OpenAI compatible",
    enabled: true,
    provider: "openai-compatible",
    baseURL: "https://api.example.com/v1",
    model: { model: "use-custom-model", isCustomModel: true, customModel: "my-model" },
  },
}

describe("detectLanguageWithSource", () => {
  beforeEach(() => {
    mockFranc.mockReset()
  })

  it("returns franc result when it is a supported language code", async () => {
    mockFranc.mockReturnValue("eng")

    await expect(
      detectLanguageWithSource("This is enough text to detect language."),
    ).resolves.toEqual({
      code: "en",
      source: "franc",
    })
  })

  it("reads franc's ISO 639-3 answer as the language's tag", async () => {
    mockFranc.mockReturnValue("cmn")
    await expect(detectLanguageWithSource("这是一段足够长的中文文本。")).resolves.toEqual({
      code: "zh-Hans",
      source: "franc",
    })

    // franc's Albanian, which the ISO 639-3 list never matched.
    mockFranc.mockReturnValue("als")
    await expect(detectLanguageWithSource("Përshëndetje, si jeni sot?")).resolves.toEqual({
      code: "sq",
      source: "franc",
    })
  })

  it("falls back when franc returns an unsupported language code", async () => {
    mockFranc.mockReturnValue("vmw")

    await expect(
      detectLanguageWithSource("Eyi je oro ni ede Yoruba fun idanwo wiwa ede."),
    ).resolves.toEqual({
      code: "und",
      source: "fallback",
    })
  })

  it("reads every language franc can answer with", async () => {
    // franc names a script it reads as one language by that language's code,
    // and lists the languages of every other script in its trigram data.
    const francCodes = [
      ...new Set([
        ...Object.keys(francScripts).filter((script) => !(script in francData)),
        ...Object.values(francData).flatMap((languages) => Object.keys(languages)),
      ]),
    ].toSorted()

    const lines: string[] = []
    for (const francCode of francCodes) {
      mockFranc.mockReturnValue(francCode)
      const { code } = await detectLanguageWithSource("This is enough text to detect language.")
      lines.push(`${francCode} -> ${code}`)
    }

    await expect(`${lines.join("\n")}\n`).toMatchFileSnapshot("./__snapshots__/franc-languages.txt")
  })

  describe("when LLM detection is enabled", () => {
    beforeEach(() => {
      toastAddMock.mockReset()
      sendMessageMock.mockReset()
    })

    it("takes the model's answer when it parses", async () => {
      sendMessageMock.mockResolvedValue({
        text: JSON.stringify({ reason: "Japanese particles", code: "ja" }),
      })
      mockFranc.mockReturnValue("eng")

      await expect(
        detectLanguageWithSource("This is enough text to detect language.", {
          enableLLM: true,
          providerRef: LOCAL_REF,
        }),
      ).resolves.toEqual({ code: "ja", source: "llm" })

      expect(mockFranc).not.toHaveBeenCalled()
    })

    it("re-asks when the answer does not parse, then answers with franc", async () => {
      sendMessageMock.mockResolvedValue({ text: "not json" })
      mockFranc.mockReturnValue("eng")

      await expect(
        detectLanguageWithSource("This is enough text to detect language.", {
          enableLLM: true,
          providerRef: LOCAL_REF,
        }),
      ).resolves.toEqual({ code: "en", source: "franc" })

      // An unparseable answer must be re-asked, not read back from a cache.
      expect(sendMessageMock).toHaveBeenCalledTimes(3)
    })

    it("stays silent when no provider is configured at all", async () => {
      getLocalConfigMock.mockResolvedValue({
        languageDetection: { mode: "llm", providerId: "" },
        providersConfig: [],
      })
      mockFranc.mockReturnValue("eng")

      // Not the same condition as a failed call: nothing is configured, so
      // there is nothing to report — the fallback resolves quietly.
      await expect(
        detectLanguageWithSource("This is enough text to detect language.", { enableLLM: true }),
      ).resolves.toEqual({ code: "en", source: "franc" })

      expect(sendMessageMock).not.toHaveBeenCalled()
      expect(toastAddMock).not.toHaveBeenCalled()
    })

    it("falls back to franc, without an LLM call, when the configured provider is disabled", async () => {
      const logs = captureLogs()
      const configuredId = DEFAULT_CONFIG.providersConfig[0]!.id
      getLocalConfigMock.mockResolvedValue({
        ...DEFAULT_CONFIG,
        languageDetection: { mode: "llm", providerId: configuredId },
        providersConfig: DEFAULT_CONFIG.providersConfig.map((provider) =>
          provider.id === configuredId
            ? { ...provider, enabled: false }
            : { ...provider, enabled: true },
        ),
      })
      mockFranc.mockReturnValue("eng")

      await expect(
        detectLanguageWithSource("This is enough text to detect language.", { enableLLM: true }),
      ).resolves.toEqual({ code: "en", source: "franc" })

      // A disabled provider is a legal state, not a failure: no request, no
      // toast, and one log line saying which state it was.
      expect(sendMessageMock).not.toHaveBeenCalled()
      expect(toastAddMock).not.toHaveBeenCalled()
      expect(logs).toContainEqual(
        logRecord("info", "Provider cannot run language detection", {
          providerId: configuredId,
          reason: "disabled",
        }),
      )
    })
  })
})
