import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { DEFAULT_PROVIDER_CONFIG } from "@/utils/constants/providers"

const getLocalConfigMock = vi.fn<(...args: any[]) => any>()
const sendMessageMock = vi.fn<(...args: any[]) => any>()
const serializeProviderRefMock = vi.fn<(...args: any[]) => any>()
const toastAddMock = vi.fn<(...args: any[]) => any>()

vi.mock("@/utils/config/storage", () => ({
  getLocalConfig: getLocalConfigMock,
}))

vi.mock("@/utils/message", () => ({
  sendMessage: sendMessageMock,
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: { add: (...args: unknown[]) => toastAddMock(...args) },
}))

// Only the network-touching resolve is replaced; canProviderRefGenerateText
// must stay real, because the task gate under test is built on it.
vi.mock("@/utils/providers/provider-ref", async () => {
  const actual = await vi.importActual<any>("@/utils/providers/provider-ref")
  return { ...actual, serializeProviderRef: serializeProviderRefMock }
})

const PROVIDER = DEFAULT_PROVIDER_CONFIG["openai-compatible"]

function configWithProvider(provider: { id: string }) {
  return {
    ...DEFAULT_CONFIG,
    providersConfig: [provider],
    videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, providerId: provider.id },
  }
}

describe("subtitles task requirements", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // The real serialize unwraps the resolved ref; the mock must too, or a
    // LocalProviderRef would come back double-wrapped.
    serializeProviderRefMock.mockImplementation(async (ref: { config: unknown }) => ({
      kind: "local",
      config: ref.config,
    }))
  })

  it("resolves the configured provider for every subtitle task", async () => {
    const { resolveSubtitlesProvider } = await import("../translator")
    const config = configWithProvider(PROVIDER) as never

    for (const task of ["lineTranslation", "summary", "segmentation"] as const) {
      // Every provider this build has can be prompted, so one ref serves the
      // line translation and the generation tasks alike.
      await expect(resolveSubtitlesProvider(config, task)).resolves.toEqual({
        status: "ok",
        ref: { kind: "local", config: PROVIDER },
      })
    }
  })

  it("reports a provider id the config does not have as none", async () => {
    const { resolveSubtitlesProvider } = await import("../translator")
    const config = {
      ...configWithProvider(PROVIDER),
      // Another provider is usable; the configured id is not. It must not be
      // borrowed.
      providersConfig: [PROVIDER, { ...DEFAULT_PROVIDER_CONFIG.anthropic, enabled: true }],
      videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, providerId: "does-not-exist" },
    } as never

    await expect(resolveSubtitlesProvider(config, "summary")).resolves.toEqual({
      status: "none",
    })
  })

  it("reports a disabled provider as none instead of borrowing another enabled one", async () => {
    const { resolveSubtitlesProvider } = await import("../translator")
    const config = {
      ...configWithProvider(PROVIDER),
      providersConfig: [
        { ...PROVIDER, enabled: false },
        { ...DEFAULT_PROVIDER_CONFIG.anthropic, enabled: true },
      ],
      videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, providerId: PROVIDER.id },
    } as never

    // Switching the provider off keeps the reference, but subtitles cannot run
    // on it — and the enabled provider next to it is not a substitute.
    await expect(resolveSubtitlesProvider(config, "lineTranslation")).resolves.toEqual({
      status: "none",
    })
  })

  it("keeps resolving the configured provider while it is enabled", async () => {
    const { resolveSubtitlesProvider } = await import("../translator")
    const config = configWithProvider(PROVIDER) as never

    await expect(resolveSubtitlesProvider(config, "lineTranslation")).resolves.toEqual({
      status: "ok",
      ref: { kind: "local", config: PROVIDER },
    })
  })

  it("uses a passed-through session ref for the summary instead of re-resolving", async () => {
    const { fetchSubtitlesSummary } = await import("../translator")
    const config = {
      ...configWithProvider(PROVIDER),
      pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, enableAIContentAware: true },
    } as never
    const sessionRef = { kind: "local" as const, config: PROVIDER }
    sendMessageMock.mockResolvedValue("a summary")

    const summary = await fetchSubtitlesSummary(
      { videoTitle: "V", subtitlesTextContent: "text" },
      config,
      sessionRef,
    )

    expect(summary).toBe("a summary")
    // A re-resolve could mint a different cache identity mid-session; the
    // session's own ref must be the one that rides the message.
    expect(serializeProviderRefMock).not.toHaveBeenCalled()
    expect(sendMessageMock).toHaveBeenCalledWith(
      "getSubtitlesSummary",
      expect.objectContaining({ providerRef: sessionRef }),
    )
  })

  it("skips the summary outright when the session narrowed its ref to null", async () => {
    const { fetchSubtitlesSummary } = await import("../translator")
    const config = {
      ...configWithProvider(PROVIDER),
      pageTranslation: { ...DEFAULT_CONFIG.pageTranslation, enableAIContentAware: true },
    } as never

    await expect(
      fetchSubtitlesSummary({ videoTitle: "V", subtitlesTextContent: "text" }, config, null),
    ).resolves.toBeNull()

    expect(serializeProviderRefMock).not.toHaveBeenCalled()
    expect(sendMessageMock).not.toHaveBeenCalled()
    expect(toastAddMock).not.toHaveBeenCalled()
  })
})
