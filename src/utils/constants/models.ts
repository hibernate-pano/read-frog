import type { JSONValue } from "ai"

// Reviewed against provider catalogs, provider deprecation pages and AI SDK docs on 2026-11-21.
// Persisted provider configs validate against these enums: only drop an ID together with a
// config migration that moves saved configs off it (the latest is v128-to-v129).
export const LLM_PROVIDER_MODELS = {
  // The OpenAI-compatible provider: any endpoint that speaks the OpenAI
  // chat-completions API (DeepSeek, SiliconFlow, OpenRouter, vLLM, LM Studio,
  // a self-hosted gateway) is reached through it by changing the base URL.
  // The model is always a custom one.
  "openai-compatible": ["use-custom-model"],
  // Anthropic's own endpoint, for a Claude key.
  anthropic: ["use-custom-model"],
  // Google's own endpoint, for a Gemini key.
  google: ["use-custom-model"],
  // The local model runner. No key, and the model name is whatever the user
  // has pulled locally.
  ollama: ["use-custom-model"],
} as const

/**
 * Model options configuration.
 * Flat list design: first match wins, more specific patterns should be placed first.
 * Options are matched by model name, not by provider.
 */
export const LLM_MODEL_OPTIONS: Array<{
  pattern: RegExp
  options: Record<string, JSONValue>
}> = [
  // Gemini - specific patterns first
  // The versionless aliases track the newest generation, which uses thinkingLevel;
  // Pro and Flash 3.7/3.8 do not accept "minimal".
  // https://ai.google.dev/gemini-api/docs/thinking
  {
    pattern:
      /^(?:gemini-pro-latest|gemini-3(?:\.1)?-pro-preview(?:-customtools)?|gemini-3\.[78]-flash|gemini-flash-latest)$/i,
    options: { thinkingConfig: { thinkingLevel: "low", includeThoughts: false } },
  },
  {
    pattern: /^gemini-flash(?:-lite)?-latest$/i,
    options: { thinkingConfig: { thinkingLevel: "minimal", includeThoughts: false } },
  },
  {
    pattern: /^gemini-3(?:\.\d+)?-.*?(?:-preview(?:-customtools)?)?$/i,
    options: { thinkingConfig: { thinkingLevel: "minimal", includeThoughts: false } },
  },
  // Gemini 4 rejects thinkingBudget, so it must not fall through to the default below.
  // Its docs do not list "minimal", so use "low" as for the Pro models.
  // https://ai-sdk.dev/providers/ai-sdk-providers/google#long-decode
  {
    pattern: /^gemini-4(?:\.\d+)?-/i,
    options: { thinkingConfig: { thinkingLevel: "low", includeThoughts: false } },
  },
  {
    pattern: /^gemini-2\.5-/i,
    options: { thinkingConfig: { thinkingBudget: 0, includeThoughts: false } },
  },
  {
    // Default for all other Gemini models
    pattern: /^gemini-/i,
    options: { thinkingConfig: { thinkingBudget: 0, includeThoughts: false } },
  },

  // Claude - use the lowest supported thinking setting.
  // https://platform.claude.com/docs/en/build-with-claude/thinking
  {
    // Adaptive-only: these reject `thinking: disabled`, so lower the effort instead.
    pattern: /^claude-(?:opus-5-5|fable-5(?:-[12])?)$/i,
    options: { effort: "low" },
  },
  {
    pattern: /^claude-sonnet-5-5$/i,
    options: { thinking: { type: "between_tools" } },
  },
  {
    pattern: /^claude-/i,
    options: { thinking: { type: "disabled" } },
  },

  // OpenAI reasoning models - use the lowest supported reasoning effort
  {
    pattern: /^(?:o1|o3|o4-mini)(?:-|$)/i,
    options: { reasoningEffort: "minimal" },
  },

  // OpenAI GPT-5 and GPT-6 - the lowest reasoning effort each model accepts, unless noted.
  // The accepted range is noted on each entry. The chat-latest variants are left out on
  // purpose: their docs do not advertise reasoning.effort.
  // https://ai-sdk.dev/providers/ai-sdk-providers/openai (reviewed 2026-11-21)
  {
    // Accepts low to max: cannot turn reasoning off.
    pattern: /^(?:openai\/)?gpt-6\.(?:1-sol|2-(?:sol|astra))$/i,
    options: { reasoningEffort: "low" },
  },
  {
    // Accepts none to max.
    pattern: /^(?:openai\/)?gpt-6\.1-terra$/i,
    options: { reasoningEffort: "none" },
  },
  {
    // Accepts low to max.
    pattern: /^(?:openai\/)?gpt-6-astra$/i,
    options: { reasoningEffort: "low" },
  },
  {
    // Accepts none to max, but recommends medium rather than the floor (since #2241).
    pattern: /^(?:openai\/)?gpt-6-sol$/i,
    options: { reasoningEffort: "medium" },
  },
  {
    // Accepts none to max, but recommends medium rather than the floor (since #2241).
    pattern: /^(?:openai\/)?gpt-6-luna$/i,
    options: { reasoningEffort: "medium" },
  },
  {
    // Accepts none to max.
    pattern: /^(?:openai\/)?gpt-5\.6(?:-(?:luna|terra|sol))?$/i,
    options: { reasoningEffort: "none" },
  },
  {
    // Accepts medium to xhigh.
    pattern: /^gpt-5\.[24]-pro$/i,
    options: { reasoningEffort: "medium" },
  },
  {
    // Accepts high only.
    pattern: /^gpt-5-pro$/i,
    options: { reasoningEffort: "high" },
  },
  {
    // Accepts none to xhigh.
    pattern: /^(?:gpt-5\.5|gpt-5\.4|gpt-5\.4-mini|gpt-5\.4-nano|gpt-5\.2)$/i,
    options: { reasoningEffort: "none" },
  },
  {
    // Accepts none to high.
    pattern: /^(?:gpt-5\.1|gpt-5\.1-codex|gpt-5\.1-codex-mini)$/i,
    options: { reasoningEffort: "none" },
  },
  {
    // Accepts minimal to high.
    pattern: /^(?:gpt-5|gpt-5-mini|gpt-5-nano|gpt-5-codex)$/i,
    options: { reasoningEffort: "minimal" },
  },

  // Grok 4.3 can disable thinking; 4.5, 4.6 and 4.7 cannot.
  {
    pattern: /^grok-4\.3$/i,
    options: { reasoningEffort: "none" },
  },
  {
    pattern: /^grok-4\.[567]$/i,
    options: { reasoningEffort: "low" },
  },
  {
    pattern: /^grok-4\.20-0309-reasoning$/i,
    options: { reasoningEffort: "low" },
  },

  // OpenAI-compatible reasoning models exposed by Groq/Cerebras and similar providers
  {
    pattern: /^(?:openai\/|accounts\/fireworks\/models\/)?gpt-oss-(?:20|120)b$/i,
    options: { reasoningEffort: "low" },
  },

  // Volcengine Doubao Seed models - disable thinking by default.
  // Keep the version suffix optional because non-Volcengine providers may expose the same model family without it.
  {
    pattern:
      /(?:^|\/)doubao-seed-(?:code-preview|1[.-](?:6(?:-(?:flash|vision))?|8)|2[.-]0-(?:lite|mini|pro|code-preview))(?:-\d{6})?$/i,
    options: { thinking: { type: "disabled" } },
  },

  // DeepSeek reasoning models - disable thinking by default.
  // `deepseek-flash` is the alias for the current V4.x Flash release. Hosts serving the open
  // weights use the point release and an optional MMDD snapshot suffix (V4.1-Flash-1017,
  // V4-Flash-0731, V4-Pro-0813).
  {
    pattern: /(?:^|\/)deepseek-(?:reasoner|flash|v4(?:\.\d+)?-(?:flash|pro)(?:-\d{4})?)$/i,
    options: { thinking: { type: "disabled" } },
  },

  // Cohere reasoning models - disable thinking by default
  {
    pattern: /^command-a-reasoning(?:-.+)?$/i,
    options: { thinking: { type: "disabled" } },
  },

  // MiniMax reasoning-capable models - disable thinking/history by default.
  // Keep this provider-agnostic because recommendation matching is model-name based.
  // MiniMax-M3.1-Flash must not match: it always thinks and errors on `thinking: disabled`.
  {
    pattern: /(?:^|\/)minimax-m(?:2(?:[.-].*)?|3)$/i,
    options: { thinking: { type: "disabled" }, reasoningHistory: "disabled" },
  },

  // Fireworks reasoning-focused models - disable thinking/history by default
  {
    pattern: /^accounts\/fireworks\/models\/(?:kimi-k2(?:[a-z0-9.-].*)?|minimax-m2(?:[.-].*)?)$/i,
    options: { thinking: { type: "disabled" }, reasoningHistory: "disabled" },
  },

  // Kimi K2 models - disable thinking/history by default.
  // Keep instruct variants untouched; they should not receive Moonshot's `thinking` options.
  // Keep this broad because recommendation matching is model-name based rather than provider-scoped.
  {
    pattern: /(?:^|\/)kimi-k2(?!-instruct(?:[a-z0-9.-].*)?$)(?:[a-z0-9.-].*)?$/i,
    options: { thinking: { type: "disabled" }, reasoningHistory: "disabled" },
  },
  // Kimi K3 and K3.1 Pro always reason and do not accept the K2 thinking options.
  {
    pattern: /^kimi-k3(?:\.1-pro(?:-highspeed)?)?$/i,
    options: { reasoningEffort: "low" },
  },

  // Namespaced Qwen3 models - disable reasoning by default.
  // Keep this before the broad Qwen rule so OpenAI-compatible Qwen3 ids can use reasoningEffort.
  {
    pattern: /(?:^|\/)qwen\/qwen3(?!.*[/.-](?:thinking|qwq)(?:[/.-]|$))[a-z0-9.-]*$/i,
    options: { reasoningEffort: "none" },
  },

  // Qwen models - disable thinking by default.
  // Keep this broad because recommendation matching is model-name based rather than provider-scoped.
  // Exclude Cerebras-style `qwen-3-*` ids; they do not support Alibaba's `enableThinking`.
  // Keep explicit thinking-only variants (for example `qwq-*` and `*-thinking`) untouched.
  {
    pattern: /(?:^|\/)qwen(?!-3-)(?!.*[/.-](?:thinking|qwq)(?:[/.-]|$)).*$/i,
    options: { enableThinking: false },
  },

  // GLM models - disable thinking (compatibility issues)
  {
    pattern: /(?:^|\/)GLM-/i,
    options: { thinking: { type: "disabled" } },
  },
]
