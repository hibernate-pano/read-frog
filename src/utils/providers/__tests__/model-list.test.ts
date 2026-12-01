import type { LLMProviderConfig } from "@/types/config/provider"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { i18n } from "@/utils/i18n"
import {
  buildProviderModelListHeaders,
  fetchProviderModels,
  parseProviderModelList,
} from "../model-list"

const { sendMessageMock } = vi.hoisted(() => ({
  sendMessageMock: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/message", () => ({
  sendMessage: sendMessageMock,
}))

const GATEWAY: LLMProviderConfig = {
  id: "magpie-local-gateway",
  name: "MAGPIE 本地网关",
  enabled: true,
  provider: "openai-compatible",
  baseURL: "http://127.0.0.1:3425/v1",
  model: { model: "use-custom-model", isCustomModel: true, customModel: "" },
}

const MODEL_LIST_BODY = JSON.stringify({
  object: "list",
  data: [
    { id: "auto/deepseek-v4.1-flash", object: "model" },
    { id: "minimax-code/MiniMax-M3.1-Flash", object: "model" },
    { id: "auto/deepseek-v4.1-flash", object: "model" },
    { id: "", object: "model" },
    { object: "model" },
    "qoder/dfmodel",
  ],
})

function ok(body: string) {
  return { status: 200, statusText: "OK", headers: [], body }
}

describe("parseProviderModelList", () => {
  it("keeps every model id, routing groups included, in the order the endpoint sent", () => {
    expect(parseProviderModelList(MODEL_LIST_BODY)).toEqual([
      "auto/deepseek-v4.1-flash",
      "minimax-code/MiniMax-M3.1-Flash",
      "qoder/dfmodel",
    ])
  })

  it("reports a non-JSON answer with the body it got", () => {
    expect(() => parseProviderModelList("<html>nope</html>")).toThrow(/not JSON/)
    expect(() => parseProviderModelList("<html>nope</html>")).toThrow(/<html>nope<\/html>/)
  })

  it("rejects a JSON answer with no data array", () => {
    expect(() => parseProviderModelList('{"models":[]}')).toThrow(/no data array/)
  })

  it("cuts a long non-JSON answer at 2 KB and says it was cut", () => {
    const body = "<html>".repeat(600)
    let message = ""
    try {
      parseProviderModelList(body)
    } catch (error) {
      message = (error as Error).message
    }

    const prefix = "Model list is not JSON: "
    const suffix = i18n.t("optionsPage.providers.modelListTruncated")
    expect(message.startsWith(prefix)).toBe(true)
    expect(message).toContain(body.slice(0, 2048))
    expect(message).toContain(suffix)
    expect(message.length).toBeLessThanOrEqual(prefix.length + 2048 + suffix.length)
  })

  it("cuts a long data-less JSON answer at 2 KB too", () => {
    const body = `{"models":["${"x".repeat(4096)}"]}`
    let message = ""
    try {
      parseProviderModelList(body)
    } catch (error) {
      message = (error as Error).message
    }

    const prefix = "Model list has no data array: "
    const suffix = i18n.t("optionsPage.providers.modelListTruncated")
    expect(message.startsWith(prefix)).toBe(true)
    expect(message).toContain(body.slice(0, 2048))
    expect(message).toContain(suffix)
    expect(message.length).toBeLessThanOrEqual(prefix.length + 2048 + suffix.length)
  })
})

describe("buildProviderModelListHeaders", () => {
  it("sends no Authorization for a gateway that needs no key", () => {
    expect(buildProviderModelListHeaders(GATEWAY)).toEqual([])
    expect(buildProviderModelListHeaders({ ...GATEWAY, apiKey: "" })).toEqual([])
  })

  it("turns a configured key into a bearer token", () => {
    expect(buildProviderModelListHeaders({ ...GATEWAY, apiKey: "sk-test" })).toEqual([
      ["Authorization", "Bearer sk-test"],
    ])
  })

  it("does not overwrite an Authorization header the user set", () => {
    expect(
      buildProviderModelListHeaders({
        ...GATEWAY,
        apiKey: "sk-test",
        headers: { authorization: "Bearer user-owned" },
      }),
    ).toEqual([["authorization", "Bearer user-owned"]])
  })
})

describe("fetchProviderModels", () => {
  beforeEach(() => {
    sendMessageMock.mockReset()
  })

  it("asks the background for GET <baseURL>/models, without credentials", async () => {
    sendMessageMock.mockResolvedValue(ok(MODEL_LIST_BODY))

    await expect(fetchProviderModels(GATEWAY)).resolves.toEqual([
      "auto/deepseek-v4.1-flash",
      "minimax-code/MiniMax-M3.1-Flash",
      "qoder/dfmodel",
    ])
    expect(sendMessageMock).toHaveBeenCalledWith("backgroundFetch", {
      url: "http://127.0.0.1:3425/v1/models",
      method: "GET",
      headers: [],
      credentials: "omit",
    })
  })

  it("normalizes a trailing slash instead of asking for //models", async () => {
    sendMessageMock.mockResolvedValue(ok(MODEL_LIST_BODY))

    await fetchProviderModels({ ...GATEWAY, baseURL: "http://127.0.0.1:3425/v1/" })

    expect(sendMessageMock).toHaveBeenCalledWith(
      "backgroundFetch",
      expect.objectContaining({ url: "http://127.0.0.1:3425/v1/models" }),
    )
  })

  it("shows the gateway's own status line and body when the list fails", async () => {
    const body = '{"error":{"message":"gateway is not running"}}'
    sendMessageMock.mockResolvedValue({ status: 502, statusText: "Bad Gateway", headers: [], body })

    await expect(fetchProviderModels(GATEWAY)).rejects.toThrow(`HTTP 502 Bad Gateway\n${body}`)
  })

  it("cuts a long HTTP error body at 2 KB and says it was cut", async () => {
    const body = "gateway trace ".repeat(300)
    sendMessageMock.mockResolvedValue({ status: 502, statusText: "Bad Gateway", headers: [], body })

    let message = ""
    try {
      await fetchProviderModels(GATEWAY)
    } catch (caught) {
      message = (caught as Error).message
    }
    const prefix = "HTTP 502 Bad Gateway\n"
    const suffix = i18n.t("optionsPage.providers.modelListTruncated")
    expect(message.startsWith(prefix)).toBe(true)
    expect(message).toContain(body.slice(0, 2048))
    expect(message).toContain(suffix)
    expect(message.length).toBeLessThanOrEqual(prefix.length + 2048 + suffix.length)
  })

  it("refuses providers whose protocol has no /models endpoint here", async () => {
    const ollama: LLMProviderConfig = {
      ...GATEWAY,
      provider: "ollama",
      baseURL: "http://127.0.0.1:11434/v1",
    }

    await expect(fetchProviderModels(ollama)).rejects.toThrow(/OpenAI-compatible/)
    expect(sendMessageMock).not.toHaveBeenCalled()
  })
})
