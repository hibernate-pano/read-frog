import type { LLMProviderConfig } from "@/types/config/provider"
import { describe, expect, it } from "vitest"
import { DEFAULT_PROVIDER_CONFIG } from "@/utils/constants/providers"
import { buildLocalGenerateTextParams } from "../generate-params"

/** A provider whose model name is the user's own — the only kind this build has. */
function anthropicWith(
  customModel: string | null,
  extra: Partial<LLMProviderConfig> = {},
): LLMProviderConfig {
  return {
    ...DEFAULT_PROVIDER_CONFIG.anthropic,
    model: { model: "use-custom-model", isCustomModel: true, customModel },
    ...extra,
  }
}

describe("buildLocalGenerateTextParams", () => {
  it("recommends the lowest supported thinking mode for each Claude model", () => {
    const optionsOf = (customModel: string) =>
      buildLocalGenerateTextParams(anthropicWith(customModel)).providerOptions

    // These models reject `thinking: disabled`, so the effort is lowered instead.
    expect(optionsOf("claude-opus-5-5")).toEqual({ anthropic: { effort: "low" } })
    expect(optionsOf("claude-fable-5-1")).toEqual({ anthropic: { effort: "low" } })
    expect(optionsOf("claude-sonnet-5-5")).toEqual({
      anthropic: { thinking: { type: "between_tools" } },
    })
    expect(optionsOf("claude-haiku-5-5")).toEqual({
      anthropic: { thinking: { type: "disabled" } },
    })
  })

  it("lets the user's own provider options replace the recommendation", () => {
    const params = buildLocalGenerateTextParams(
      anthropicWith("claude-opus-5-5", { providerOptions: { effort: "high" } }),
    )

    expect(params.providerOptions).toEqual({ anthropic: { effort: "high" } })
  })

  it("sends no options for a model it has no recommendation for", () => {
    expect(
      buildLocalGenerateTextParams(anthropicWith("my-self-hosted-model")).providerOptions,
    ).toBeUndefined()
  })

  it("passes the configured temperature through", () => {
    expect(
      buildLocalGenerateTextParams(anthropicWith("claude-sonnet-5-5", { temperature: 0.2 }))
        .temperature,
    ).toBe(0.2)
    // No temperature saved means none sent, so the provider's default applies.
    expect(
      buildLocalGenerateTextParams(anthropicWith("claude-sonnet-5-5")).temperature,
    ).toBeUndefined()
  })
})
