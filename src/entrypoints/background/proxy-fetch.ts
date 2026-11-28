import type { ProxyResponse } from "@/types/proxy-fetch"
import { browser } from "#imports"
import { DEFAULT_PROXY_CACHE_TTL_MS } from "@/utils/constants/proxy-fetch"
import { createLogger } from "@/utils/logging/logger"
import { onMessage } from "@/utils/message"
import { SessionCacheGroupRegistry } from "../../utils/session-cache/session-cache-group-registry"

const log = createLogger("background/proxy-fetch")

/** The proxy answers with whatever the background can reach, so only these may be asked for. */
const PROXYABLE_PROTOCOLS = new Set(["http:", "https:"])

function assertProxyableUrl(url: unknown): void {
  if (typeof url !== "string") {
    throw new Error("backgroundFetch needs a URL")
  }

  let protocol: string
  try {
    protocol = new URL(url).protocol
  } catch {
    throw new Error("backgroundFetch cannot read the target URL")
  }

  if (!PROXYABLE_PROTOCOLS.has(protocol)) {
    throw new Error(`backgroundFetch only proxies http(s) URLs, not ${protocol}`)
  }
}

/**
 * This proxy fetches with the background's permissions and, for the extension's
 * own pages, its cookies: it belongs to the extension alone. The manifest has no
 * `externally_connectable`, so another extension only reaches
 * `onMessageExternal` and a page cannot send to `runtime.onMessage` at all;
 * `sender.id` is the trust boundary, while `sender.url` only describes which of
 * our contexts (an extension page, a content script) sent the message.
 */
function isOwnExtensionSender(sender: { id?: string } | undefined): boolean {
  return sender?.id === browser.runtime.id
}

function encodeArrayBufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ""
  const chunkSize = 0x8000

  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, index + chunkSize)
    binary += String.fromCharCode(...chunk)
  }

  return btoa(binary)
}

export function proxyFetch() {
  // Simplified: No need for in-memory Map, CacheRegistry handles everything
  async function getSessionCache(groupKey: string) {
    return await SessionCacheGroupRegistry.getCacheGroup(groupKey)
  }

  // Global cache invalidation function
  async function invalidateAllCache() {
    log.debug("Invalidating all cache")
    await SessionCacheGroupRegistry.clearAllCacheGroup()
  }

  // Proxy cross-origin fetches for content scripts and other contexts
  onMessage("backgroundFetch", async (message): Promise<ProxyResponse> => {
    if (!isOwnExtensionSender(message.sender)) {
      log.warn("Rejected a background fetch from outside the extension", {
        senderId: message.sender?.id,
        senderUrl: message.sender?.url,
      })
      throw new Error("backgroundFetch is only available to this extension")
    }

    log.debug("Background fetch", { data: message.data })

    const {
      url,
      method,
      headers,
      body,
      credentials,
      redirect,
      cacheConfig,
      responseType = "text",
    } = message.data

    assertProxyableUrl(url)

    const {
      enabled: cacheEnabled = false,
      groupKey: cacheGroupKey = "default",
      ttl: cacheTtl = DEFAULT_PROXY_CACHE_TTL_MS,
    } = cacheConfig ?? {}

    async function getCached(
      reqMethod: string,
      targetUrl: string,
    ): Promise<ProxyResponse | undefined> {
      if (!cacheEnabled) return undefined

      const sessionCache = await getSessionCache(cacheGroupKey)
      return await sessionCache.get(reqMethod, targetUrl, cacheTtl)
    }

    async function setCached(
      reqMethod: string,
      targetUrl: string,
      resp: ProxyResponse,
    ): Promise<void> {
      if (!cacheEnabled) return

      const sessionCache = await getSessionCache(cacheGroupKey)
      await sessionCache.set(reqMethod, targetUrl, resp)
    }

    async function invalidateCache(groupKey?: string): Promise<void> {
      log.debug("Invalidate cache", { groupKey })
      if (groupKey) {
        const sessionCache = await getSessionCache(groupKey)
        await sessionCache.clear()
      } else {
        await invalidateAllCache()
      }
    }

    const finalMethod = (method ?? "GET").toUpperCase()

    // Check cache for GET requests
    if (finalMethod === "GET" && cacheEnabled) {
      const cached = await getCached(finalMethod, url)
      if (cached) return cached
    }

    // Aggressive mode: pre-clear cache before mutations to avoid race with subsequent GETs
    if (finalMethod !== "GET") {
      await invalidateCache(cacheGroupKey)
    }

    const response = await fetch(url, {
      method: finalMethod,
      headers: headers ? new Headers(headers) : undefined,
      body,
      // Never send cookies unless the caller asked for it by name: the proxy is
      // reachable with arbitrary URLs, and a default of "include" would let any
      // request that gets through carry the user's session.
      credentials: credentials ?? "omit",
      redirect,
    })

    const responseHeaders: [string, string][] = [...response.headers.entries()]
    const responseBody =
      responseType === "base64"
        ? encodeArrayBufferToBase64(await response.arrayBuffer())
        : await response.text()

    const result = {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
      body: responseBody,
      bodyEncoding: responseType,
    }

    log.debug("Response without cache", { result })

    // Handle caching based on response
    if (cacheEnabled) {
      if (finalMethod === "GET") {
        // For auth requests: 401/403 implies session invalid -> clear cache
        if (result.status === 401 || result.status === 403) {
          await invalidateCache(cacheGroupKey)
        }
        // Only cache successful GET responses
        else if (result.status >= 200 && result.status < 300) {
          await setCached(finalMethod, url, result)
        }
      } else {
        // For auth mutations: only invalidate cache if mutation succeeded
        if (result.status >= 200 && result.status < 300) {
          await invalidateCache(cacheGroupKey)
        }
      }
    }

    return result
  })
}
