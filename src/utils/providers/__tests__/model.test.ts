import type { LLMProviderConfig } from "@/types/config/provider"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { FORCED_PROVIDER_HEADERS } from "@/utils/constants/providers"
import { getLanguageModelForConfig } from "../model"

const {
  anthropicLanguageModelMock,
  googleLanguageModelMock,
  openAICompatibleLanguageModelMock,
  ollamaLanguageModelMock,
  createAnthropicMock,
  createGoogleMock,
  createOllamaMock,
  createOpenAICompatibleMock,
} = vi.hoisted(() => {
  const innerAnthropicLanguageModelMock = vi.fn<(...args: any[]) => any>()
  const innerGoogleLanguageModelMock = vi.fn<(...args: any[]) => any>()
  const innerOpenAICompatibleLanguageModelMock = vi.fn<(...args: any[]) => any>()
  const innerOllamaLanguageModelMock = vi.fn<(...args: any[]) => any>()
  const innerCreateAnthropicMock = vi.fn<(...args: any[]) => any>(
    (_options?: Record<string, unknown>) => ({
      languageModel: innerAnthropicLanguageModelMock,
    }),
  )
  const innerCreateGoogleMock = vi.fn<(...args: any[]) => any>(
    (_options?: Record<string, unknown>) => ({
      languageModel: innerGoogleLanguageModelMock,
    }),
  )
  const innerCreateOpenAICompatibleMock = vi.fn<(...args: any[]) => any>(
    (_options?: Record<string, unknown>) => ({
      languageModel: innerOpenAICompatibleLanguageModelMock,
    }),
  )
  const innerCreateOllamaMock = vi.fn<(...args: any[]) => any>(
    (_options?: Record<string, unknown>) => ({
      languageModel: innerOllamaLanguageModelMock,
    }),
  )

  return {
    anthropicLanguageModelMock: innerAnthropicLanguageModelMock,
    googleLanguageModelMock: innerGoogleLanguageModelMock,
    openAICompatibleLanguageModelMock: innerOpenAICompatibleLanguageModelMock,
    ollamaLanguageModelMock: innerOllamaLanguageModelMock,
    createAnthropicMock: innerCreateAnthropicMock,
    createGoogleMock: innerCreateGoogleMock,
    createOllamaMock: innerCreateOllamaMock,
    createOpenAICompatibleMock: innerCreateOpenAICompatibleMock,
  }
})

vi.mock("@ai-sdk/anthropic", () => ({
  createAnthropic: createAnthropicMock,
}))

vi.mock("@ai-sdk/google", () => ({
  createGoogleGenerativeAI: createGoogleMock,
}))

vi.mock("@ai-sdk/openai-compatible", () => ({
  createOpenAICompatible: createOpenAICompatibleMock,
}))

vi.mock("ai-sdk-ollama", () => ({
  createOllama: createOllamaMock,
}))

function createAnthropicProviderConfig(headers?: Record<string, unknown>): LLMProviderConfig {
  return {
    id: "anthropic-default",
    name: "Anthropic",
    enabled: true,
    provider: "anthropic",
    apiKey: "test-key",
    baseURL: "https://api.anthropic.com/v1",
    model: {
      model: "use-custom-model",
      isCustomModel: true,
      customModel: "claude-haiku-4-5",
    },
    ...(headers !== undefined && { headers }),
  }
}

function createGoogleProviderConfig(): LLMProviderConfig {
  return {
    id: "google-default",
    name: "Google",
    enabled: true,
    provider: "google",
    apiKey: "google-key",
    model: {
      model: "use-custom-model",
      isCustomModel: true,
      customModel: "gemini-2.5-flash",
    },
  }
}

function createOllamaProviderConfig(providerOptions?: Record<string, unknown>): LLMProviderConfig {
  return {
    id: "ollama-default",
    name: "Ollama",
    enabled: true,
    provider: "ollama",
    baseURL: "http://127.0.0.1:11434/",
    model: {
      model: "use-custom-model",
      isCustomModel: true,
      customModel: "gemma3:4b",
    },
    ...(providerOptions !== undefined && { providerOptions }),
  }
}

describe("getLanguageModelForConfig", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    anthropicLanguageModelMock.mockReturnValue("anthropic-model")
    googleLanguageModelMock.mockReturnValue("google-model")
    openAICompatibleLanguageModelMock.mockReturnValue("custom-model")
    ollamaLanguageModelMock.mockReturnValue("ollama-model")
  })

  it("builds Anthropic with its own SDK and the forced browser-access header", () => {
    const result = getLanguageModelForConfig(createAnthropicProviderConfig())

    expect(result).toBe("anthropic-model")
    expect(createAnthropicMock).toHaveBeenCalledWith({
      baseURL: "https://api.anthropic.com/v1",
      apiKey: "test-key",
      headers: FORCED_PROVIDER_HEADERS.anthropic,
    })
    expect(anthropicLanguageModelMock).toHaveBeenCalledWith("claude-haiku-4-5")
  })

  it("builds Google with its own SDK", () => {
    const result = getLanguageModelForConfig(createGoogleProviderConfig())

    expect(result).toBe("google-model")
    expect(createGoogleMock).toHaveBeenCalledWith({ apiKey: "google-key" })
    expect(googleLanguageModelMock).toHaveBeenCalledWith("gemini-2.5-flash")
  })

  it("passes Ollama root base URL and disables think on the language model", () => {
    const result = getLanguageModelForConfig(createOllamaProviderConfig({ think: true }))

    expect(result).toBe("ollama-model")
    expect(createOllamaMock).toHaveBeenCalledWith({
      baseURL: "http://127.0.0.1:11434/",
    })
    expect(ollamaLanguageModelMock).toHaveBeenCalledWith("gemma3:4b", { think: false })
  })

  it("merges user headers over Anthropic's forced browser-access header", () => {
    getLanguageModelForConfig(createAnthropicProviderConfig({ "X-Test": "1" }))

    expect(createAnthropicMock).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: {
          "X-Test": "1",
          ...FORCED_PROVIDER_HEADERS.anthropic,
        },
      }),
    )
  })

  it("still sends Anthropic's forced header when user headers are an explicit empty object", () => {
    getLanguageModelForConfig(createAnthropicProviderConfig({}))

    expect(createAnthropicMock).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: FORCED_PROVIDER_HEADERS.anthropic,
      }),
    )
  })

  it("passes custom headers for OpenAI-compatible providers", () => {
    const result = getLanguageModelForConfig({
      id: "custom-openai",
      name: "Custom Provider",
      enabled: true,
      provider: "openai-compatible",
      apiKey: "custom-key",
      baseURL: "http://127.0.0.1:1234/v1",
      model: {
        model: "use-custom-model",
        isCustomModel: true,
        customModel: "huihui-hy-mt1.5-1.8b-abliterated",
      },
      headers: {
        "HTTP-Referer": "https://example.com",
        "X-Title": "Read Frog",
      },
    })

    expect(result).toBe("custom-model")
    expect(createOpenAICompatibleMock).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "openai-compatible",
        baseURL: "http://127.0.0.1:1234/v1",
        apiKey: "custom-key",
        headers: {
          "HTTP-Referer": "https://example.com",
          "X-Title": "Read Frog",
        },
      }),
    )
    expect(openAICompatibleLanguageModelMock).toHaveBeenCalledWith(
      "huihui-hy-mt1.5-1.8b-abliterated",
    )
  })
})
