// @vitest-environment jsdom
import type { LLMProviderConfig } from "@/types/config/provider"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { sendMessageMock, fetchProviderModelsMock } = vi.hoisted(() => ({
  sendMessageMock: vi.fn<(...args: any[]) => any>(),
  fetchProviderModelsMock: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/i18n", () => ({ i18n: { t: (key: string) => key } }))
vi.mock("@/utils/message", () => ({ sendMessage: sendMessageMock }))
vi.mock("@/utils/providers/model-list", () => ({ fetchProviderModels: fetchProviderModelsMock }))
vi.mock("@/components/recovery/config-recovery-notice", () => ({
  ConfigRecoveryNotice: () => null,
}))

// Imported after the mocks above so the row renders without the provider layer.
import { ProviderRow } from "../options-app"

const GATEWAY: LLMProviderConfig = {
  id: "magpie-local-gateway",
  name: "MAGPIE 本地网关",
  enabled: true,
  provider: "openai-compatible",
  baseURL: "http://127.0.0.1:3425/v1",
  model: { model: "use-custom-model", isCustomModel: true, customModel: "" },
}

function renderRow(provider: LLMProviderConfig) {
  return render(
    <ProviderRow provider={provider} canDelete onDelete={() => {}} onChange={() => {}} />,
  )
}

function testButton() {
  return screen.getByRole("button", { name: "optionsPage.providers.test" })
}

function loadModelsButton() {
  return screen.getByRole("button", { name: "optionsPage.providers.loadModels" })
}

describe("ProviderRow", () => {
  beforeEach(() => {
    sendMessageMock.mockReset()
    fetchProviderModelsMock.mockReset()
  })

  afterEach(cleanup)

  it("answers an empty model locally instead of calling the provider", async () => {
    renderRow(GATEWAY)

    fireEvent.click(testButton())

    expect(await screen.findByText("optionsPage.providers.testNoModel")).toBeInTheDocument()
    expect(sendMessageMock).not.toHaveBeenCalled()
  })

  it("treats a whitespace-only model as empty", async () => {
    renderRow({ ...GATEWAY, model: { ...GATEWAY.model, customModel: "   " } })

    fireEvent.click(testButton())

    expect(await screen.findByText("optionsPage.providers.testNoModel")).toBeInTheDocument()
    expect(sendMessageMock).not.toHaveBeenCalled()
  })

  it("still tests a provider that has a model", async () => {
    sendMessageMock.mockResolvedValue({ text: "ok" })
    renderRow({ ...GATEWAY, model: { ...GATEWAY.model, customModel: "auto/deepseek-v4.1-flash" } })

    fireEvent.click(testButton())

    expect(await screen.findByText("optionsPage.providers.testOk")).toBeInTheDocument()
    expect(sendMessageMock).toHaveBeenCalledWith(
      "backgroundGenerateText",
      expect.objectContaining({ maxRetries: 0 }),
    )
  })

  it("drops a fetched model list when the base URL changes", async () => {
    fetchProviderModelsMock.mockResolvedValue(["auto/deepseek-v4.1-flash"])
    const { rerender } = renderRow(GATEWAY)

    fireEvent.click(loadModelsButton())
    expect(
      await screen.findByRole("option", { name: "auto/deepseek-v4.1-flash" }),
    ).toBeInTheDocument()

    rerender(
      <ProviderRow
        provider={{ ...GATEWAY, baseURL: "http://127.0.0.1:9999/v1" }}
        canDelete
        onDelete={() => {}}
        onChange={() => {}}
      />,
    )

    await waitFor(() => {
      expect(
        screen.queryByRole("option", { name: "auto/deepseek-v4.1-flash" }),
      ).not.toBeInTheDocument()
    })
  })

  it("drops a model-list error when the base URL changes", async () => {
    fetchProviderModelsMock.mockRejectedValue(new Error("HTTP 502 Bad Gateway"))
    const { rerender } = renderRow(GATEWAY)

    fireEvent.click(loadModelsButton())
    expect(await screen.findByText("HTTP 502 Bad Gateway")).toBeInTheDocument()

    rerender(
      <ProviderRow
        provider={{ ...GATEWAY, baseURL: "http://127.0.0.1:9999/v1" }}
        canDelete
        onDelete={() => {}}
        onChange={() => {}}
      />,
    )

    await waitFor(() => {
      expect(screen.queryByText("HTTP 502 Bad Gateway")).not.toBeInTheDocument()
    })
  })

  it("keeps the list when a re-render does not change the base URL", async () => {
    fetchProviderModelsMock.mockResolvedValue(["auto/deepseek-v4.1-flash"])
    const { rerender } = renderRow(GATEWAY)

    fireEvent.click(loadModelsButton())
    expect(
      await screen.findByRole("option", { name: "auto/deepseek-v4.1-flash" }),
    ).toBeInTheDocument()

    rerender(
      <ProviderRow
        provider={{ ...GATEWAY, apiKey: "sk-test" }}
        canDelete
        onDelete={() => {}}
        onChange={() => {}}
      />,
    )

    expect(screen.getByRole("option", { name: "auto/deepseek-v4.1-flash" })).toBeInTheDocument()
  })

  it("ignores a model list that arrives after the base URL changed", async () => {
    let resolveList: ((models: string[]) => void) | undefined
    fetchProviderModelsMock.mockReturnValue(
      new Promise<string[]>((resolve) => {
        resolveList = resolve
      }),
    )
    const { rerender } = renderRow(GATEWAY)

    fireEvent.click(loadModelsButton())
    rerender(
      <ProviderRow
        provider={{ ...GATEWAY, baseURL: "http://127.0.0.1:9999/v1" }}
        canDelete
        onDelete={() => {}}
        onChange={() => {}}
      />,
    )
    await act(async () => {
      resolveList?.(["stale/model"])
    })

    expect(screen.queryByRole("option", { name: "stale/model" })).not.toBeInTheDocument()
  })
})

describe("typing a provider field", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function renderTyping(onChange: (next: LLMProviderConfig) => void) {
    return render(
      <ProviderRow provider={GATEWAY} canDelete onDelete={() => {}} onChange={onChange} />,
    )
  }

  it("writes a typed URL once, after the reader pauses", () => {
    const onChange = vi.fn<(next: LLMProviderConfig) => void>()
    renderTyping(onChange)
    const field = screen.getByDisplayValue(GATEWAY.baseURL)

    fireEvent.change(field, { target: { value: "http://127.0.0.1:1/v1" } })
    fireEvent.change(field, { target: { value: "http://127.0.0.1:12/v1" } })
    fireEvent.change(field, { target: { value: "http://127.0.0.1:123/v1" } })

    expect(onChange).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ baseURL: "http://127.0.0.1:123/v1" }),
    )
  })

  it("writes an API key at once when the field is left", () => {
    const onChange = vi.fn<(next: LLMProviderConfig) => void>()
    renderTyping(onChange)
    const field = screen.getByLabelText("optionsPage.providers.apiKey")

    fireEvent.change(field, { target: { value: "sk-half-typed" } })
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.blur(field)

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "sk-half-typed" }))
  })

  it("writes a typed model before the row goes away", () => {
    const onChange = vi.fn<(next: LLMProviderConfig) => void>()
    const provider = { ...GATEWAY, model: { ...GATEWAY.model, customModel: "deepseek-chat" } }
    const { unmount } = render(
      <ProviderRow provider={provider} canDelete onDelete={() => {}} onChange={onChange} />,
    )
    const field = screen.getByDisplayValue("deepseek-chat")

    fireEvent.change(field, { target: { value: "auto/last-word" } })
    unmount()

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        model: expect.objectContaining({ customModel: "auto/last-word" }),
      }),
    )
  })
})
