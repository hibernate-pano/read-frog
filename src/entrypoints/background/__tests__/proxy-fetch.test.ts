import type { ProxyRequest, ProxyResponse } from "@/types/proxy-fetch"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { browser } from "#imports"

const { onMessageMock, getCacheGroupMock } = vi.hoisted(() => ({
  onMessageMock: vi.fn<(...args: any[]) => any>(),
  getCacheGroupMock: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/message", () => ({ onMessage: onMessageMock }))

// The cache read is the thing the protocol check must beat: watch the group
// registry, which every `getSessionCache` call goes through.
vi.mock("@/utils/session-cache/session-cache-group-registry", () => ({
  SessionCacheGroupRegistry: {
    getCacheGroup: getCacheGroupMock,
    clearAllCacheGroup: vi.fn<(...args: any[]) => any>(),
  },
}))

interface Sender {
  id?: string
  url?: string
  tab?: { id?: number }
}

type FetchHandler = (message: { data: ProxyRequest; sender?: Sender }) => Promise<ProxyResponse>

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()

function extensionPageSender(): Sender {
  return { id: browser.runtime.id, url: browser.runtime.getURL("/options.html") }
}

async function setupProxyFetch(): Promise<FetchHandler> {
  const { proxyFetch } = await import("../proxy-fetch")
  proxyFetch()

  const registration = onMessageMock.mock.calls.find(([name]) => name === "backgroundFetch")
  if (!registration) {
    throw new Error("backgroundFetch handler was not registered")
  }
  return registration[1] as FetchHandler
}

function fetchInit(call = 0): RequestInit {
  const init = fetchMock.mock.calls[call]?.[1]
  if (!init) {
    throw new Error(`fetch call ${call} has no init`)
  }
  return init
}

describe("background proxy fetch", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fakeBrowser.reset()
    fetchMock.mockReset()
    fetchMock.mockResolvedValue(new Response("ok", { status: 200, statusText: "OK" }))
    vi.stubGlobal("fetch", fetchMock)
    getCacheGroupMock.mockReset()
    getCacheGroupMock.mockResolvedValue({
      get: vi.fn<(...args: any[]) => any>().mockResolvedValue(undefined),
      set: vi.fn<(...args: any[]) => any>(),
      clear: vi.fn<(...args: any[]) => any>(),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("proxies an http(s) request for an extension page and omits credentials by default", async () => {
    const handler = await setupProxyFetch()

    const response = await handler({
      data: {
        url: "https://api.example.com/v1/chat",
        method: "post",
        headers: [["Content-Type", "application/json"]],
        body: "{}",
      },
      sender: extensionPageSender(),
    })

    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.com/v1/chat",
      expect.objectContaining({ method: "POST", body: "{}", credentials: "omit" }),
    )
    expect(response).toEqual(
      expect.objectContaining({ status: 200, statusText: "OK", body: "ok", bodyEncoding: "text" }),
    )
  })

  it.each([
    "file:///Users/someone/statement.html",
    "chrome-extension://test-extension-id/options.html",
    "data:text/plain,hello",
    "ftp://example.com/file",
  ])("refuses to proxy %s", async (url) => {
    const handler = await setupProxyFetch()

    await expect(handler({ data: { url }, sender: extensionPageSender() })).rejects.toThrow(
      /only proxies http\(s\) URLs/,
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(["file:///Users/someone/statement.html", "data:text/plain,hello"])(
    "rejects %s before the cache is read, even when caching is enabled",
    async (url) => {
      const handler = await setupProxyFetch()

      await expect(
        handler({
          data: { url, method: "GET", cacheConfig: { enabled: true, groupKey: "cache-key" } },
          sender: extensionPageSender(),
        }),
      ).rejects.toThrow(/only proxies http\(s\) URLs/)

      // The protocol check must run first: a cache hit would otherwise return
      // an arbitrary non-http(s) payload without ever fetching it.
      expect(getCacheGroupMock).not.toHaveBeenCalled()
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it("refuses a URL it cannot read", async () => {
    const handler = await setupProxyFetch()

    await expect(
      handler({ data: { url: "not a url" }, sender: extensionPageSender() }),
    ).rejects.toThrow(/cannot read the target URL/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("refuses a sender from another extension", async () => {
    const handler = await setupProxyFetch()

    await expect(
      handler({
        data: { url: "https://api.example.com/v1/models" },
        sender: { id: "another-extension", url: "chrome-extension://another-extension/page.html" },
      }),
    ).rejects.toThrow(/only available to this extension/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("serves the extension's own content script, whose url is the page", async () => {
    const handler = await setupProxyFetch()

    const response = await handler({
      data: { url: "https://cdn.example.com/logo.webp" },
      sender: { id: browser.runtime.id, url: "https://example.com/article", tab: { id: 7 } },
    })

    expect(fetchMock).toHaveBeenCalledOnce()
    expect(response).toEqual(expect.objectContaining({ status: 200, body: "ok" }))
  })

  it("keeps a credentials mode the caller asked for by name", async () => {
    const handler = await setupProxyFetch()

    await handler({
      data: { url: "https://api.example.com/v1/chat", credentials: "include" },
      sender: extensionPageSender(),
    })

    expect(fetchInit().credentials).toBe("include")
  })

  it("serves the request shapes the two existing callers send", async () => {
    const handler = await setupProxyFetch()

    // The settings page reading a provider's model list.
    await handler({
      data: {
        url: "https://api.example.com/v1/models",
        method: "GET",
        headers: [["Authorization", "Bearer sk-test"]],
        credentials: "omit",
      },
      sender: extensionPageSender(),
    })
    // The content-script asset path, which sends these fields explicitly.
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])))
    const asset = await handler({
      data: {
        url: "https://cdn.example.com/logo.webp",
        method: "GET",
        headers: undefined,
        body: undefined,
        credentials: "omit",
        cacheConfig: undefined,
        responseType: "base64",
      },
      sender: { id: browser.runtime.id, url: "https://example.com/article", tab: { id: 7 } },
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchInit(0).credentials).toBe("omit")
    expect(fetchInit(1).credentials).toBe("omit")
    expect(asset).toEqual(expect.objectContaining({ body: "AQID", bodyEncoding: "base64" }))
  })
})
