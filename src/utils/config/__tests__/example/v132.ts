import type { TestSeriesObject } from "./types"

/**
 * Frozen v132 fixtures. Written out in full on purpose: an example file that
 * spreads the previous version is not a snapshot, because editing v131 would
 * silently change what v132 asserts.
 *
 * Delta from v131: every provider is one of the four kinds this build has —
 * OpenAI-compatible endpoints keep their id, base URL, key and model, the
 * Gemini entries stay `google`, and the machine-translation services are
 * gone. The removed sections (TTS, custom actions, the hosted Built-in AI,
 * beta experience, the side panel) are stripped, user site rules are kept, the
 * selection toolbar keeps only its translate feature, and every provider
 * reference lands on a provider that still exists.
 */

export const testSeries: TestSeriesObject = {
  "complex-config-from-v020": {
    description: "Adds opacity to selection toolbar",
    config: {
      translationHub: {
        enabled: true,
        shortcut: "Alt+Shift+H",
        selectedProviderIds: null,
        sourceCode: null,
        targetCode: null,
        promptId: "123e4567-e89b-12d3-a456-426614174000",
      },
      siteRules: {
        userRules: [],
        disabledBuiltInRules: [],
      },
      language: {
        sourceCode: "es",
        targetCode: "en",
        level: "advanced",
      },
      providersConfig: [
        {
          id: "jalapenocloud-default",
          name: "Jalapeno Cloud",
          description: "Enterprise-grade AI used by top teams — now made for you!",
          enabled: true,
          provider: "openai-compatible",
          baseURL: "https://api.jalapeno-cloud.ai/v1",
          providerOptions: {
            chat_template_kwargs: {
              thinking: false,
            },
          },
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "DeepSeek-V4-Flash",
          },
        },
        {
          id: "openai-default",
          name: "OpenAI",
          description: "Provides models like GPT-4o",
          enabled: true,
          provider: "openai-compatible",
          apiKey: "sk-custom-prompt-key",
          baseURL: "https://api.openai.com/v1",
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "translate-gpt-custom",
          },
        },
        {
          id: "deepseek-default",
          name: "DeepSeek",
          description: "Recommend to use in China",
          enabled: true,
          provider: "openai-compatible",
          apiKey: "ds-custom",
          baseURL: "https://api.custom.com/v1",
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "deepseek-flash",
          },
        },
        {
          id: "google-default",
          name: "Gemini",
          description: "Google's flagship AI models with advanced reasoning capabilities",
          enabled: true,
          provider: "google",
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "gemini-2.5-pro",
          },
        },
        {
          id: "ifapi-default",
          name: "IF API",
          description: "GPT, Claude, Gemini and more, from 10% of list price",
          enabled: true,
          provider: "openai-compatible",
          baseURL: "https://cn.ifapi.org/v1",
          providerOptions: {
            reasoning_effort: "none",
          },
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "gpt-6-luna",
          },
        },
      ],
      pageTranslation: {
        enabled: true,
        providerId: "openai-default",
        mode: "translationOnly",
        modeShortcut: "Alt+Shift+M",
        enableAIContentAware: false,
        node: {
          enabled: true,
          hotkey: "alt",
          shortcut: "Alt+Q",
          forceRetranslation: false,
        },
        page: {
          range: "all",
          translateTitle: true,
          autoTranslatePatterns: ["*.spanish-news.com", "*.elmundo.es"],
          neverAutoTranslatePatterns: [],
          autoTranslateLanguages: [],
          shortcut: "Alt+B",
          preload: {
            margin: 1000,
            threshold: 0,
          },
          minCharactersPerNode: 0,
          minWordsPerNode: 0,
          enableTargetLanguageSkip: true,
          skipLanguages: [],
        },
        customPromptsConfig: {
          promptId: "123e4567-e89b-12d3-a456-426614174000",
          patterns: [
            {
              id: "123e4567-e89b-12d3-a456-426614174000",
              name: "Technical Translation",
              systemPrompt: "",
              prompt:
                "Technical translation from Spanish to {{targetLanguage}}. Preserve technical terms and accuracy:\n{{input}}",
            },
          ],
        },
        requestQueueConfig: {
          capacity: 400,
          rate: 8,
          timeoutMs: 20000,
        },
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 4,
        },
        translationNodeStyle: {
          preset: "blur",
          isCustom: false,
          customCSS: null,
        },
      },
      floatingButton: {
        enabled: true,
        position: 0.75,
        disabledFloatingButtonPatterns: ["*.github.com"],
        clickAction: "panel",
        locked: false,
        side: "right",
      },
      selectionToolbar: {
        enabled: false,
        disabledSelectionToolbarPatterns: [],
        opacity: 100,
        placement: "followDirection",
        features: {
          translate: {
            enabled: true,
            providerId: "openai-default",
            shortcut: "Alt+T",
          },
        },
      },
      contextMenu: {
        enabled: true,
      },
      videoSubtitles: {
        enabled: true,
        platforms: {
          youtube: "off",
          xcom: "off",
          netflix: "off",
          bilibili: "off",
          udemy: "off",
          edx: "off",
        },
        providerId: "openai-default",
        style: {
          displayMode: "bilingual",
          translationPosition: "above",
          main: {
            fontFamily: "system",
            fontScale: 100,
            color: "#FFFFFF",
            fontWeight: 400,
          },
          translation: {
            fontFamily: "system",
            fontScale: 100,
            color: "#FFFFFF",
            fontWeight: 400,
          },
          container: {
            backgroundOpacity: 75,
          },
          customCSS: null,
        },
        aiSegmentation: false,
        wordLookupActionId: "default-dictionary",
        pauseOnHover: false,
        requestQueueConfig: {
          capacity: 400,
          rate: 8,
          timeoutMs: 20000,
        },
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 4,
        },
        customPromptsConfig: {
          promptId: "default",
          patterns: [],
        },
        position: {
          percent: 10,
          anchor: "bottom",
        },
        toggleShortcut: "Alt+C",
      },
      inputTranslation: {
        enabled: true,
        providerId: "openai-default",
        fromLang: "targetCode",
        toLang: "sourceCode",
        enableCycle: false,
        timeThreshold: 300,
      },
      siteControl: {
        mode: "blacklist",
        blacklistPatterns: [],
        whitelistPatterns: [],
      },
      languageDetection: {
        mode: "basic",
        providerId: "openai-default",
      },
      uiLanguage: "auto",
      glossary: {
        enabled: true,
      },
      useOnlyMyKey: {
        enabled: true,
      },
    },
  },
  "config-with-llm-detection-enabled": {
    description:
      "Single provider, LLM detection mode; features get enabled toggles and speak added",
    config: {
      translationHub: {
        enabled: true,
        shortcut: "Alt+Shift+H",
        selectedProviderIds: null,
        sourceCode: null,
        targetCode: null,
        promptId: "default",
      },
      siteRules: {
        userRules: [],
        disabledBuiltInRules: [],
      },
      language: {
        sourceCode: "ja",
        targetCode: "en",
        level: "beginner",
      },
      providersConfig: [
        {
          id: "jalapenocloud-default",
          name: "Jalapeno Cloud",
          description: "Enterprise-grade AI used by top teams — now made for you!",
          enabled: true,
          provider: "openai-compatible",
          baseURL: "https://api.jalapeno-cloud.ai/v1",
          providerOptions: {
            chat_template_kwargs: {
              thinking: false,
            },
          },
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "DeepSeek-V4-Flash",
          },
        },
        {
          id: "google-default",
          name: "Gemini",
          description: "Google's flagship AI models with advanced reasoning capabilities",
          enabled: true,
          provider: "google",
          apiKey: "goog-key",
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "gemini-2.5-pro",
          },
        },
        {
          id: "ifapi-default",
          name: "IF API",
          description: "GPT, Claude, Gemini and more, from 10% of list price",
          enabled: true,
          provider: "openai-compatible",
          baseURL: "https://cn.ifapi.org/v1",
          providerOptions: {
            reasoning_effort: "none",
          },
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "gpt-6-luna",
          },
        },
      ],
      pageTranslation: {
        enabled: true,
        providerId: "google-default",
        mode: "translationOnly",
        modeShortcut: "Alt+Shift+M",
        enableAIContentAware: false,
        node: {
          enabled: true,
          hotkey: "alt",
          shortcut: "Alt+Q",
          forceRetranslation: false,
        },
        page: {
          range: "all",
          translateTitle: true,
          autoTranslatePatterns: [],
          neverAutoTranslatePatterns: [],
          autoTranslateLanguages: [],
          shortcut: "Alt+B",
          preload: {
            margin: 1000,
            threshold: 0,
          },
          minCharactersPerNode: 0,
          minWordsPerNode: 0,
          enableTargetLanguageSkip: true,
          skipLanguages: [],
        },
        customPromptsConfig: {
          promptId: "default",
          patterns: [],
        },
        requestQueueConfig: {
          capacity: 200,
          rate: 2,
          timeoutMs: 20000,
        },
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 4,
        },
        translationNodeStyle: {
          preset: "default",
          isCustom: false,
          customCSS: null,
        },
      },
      floatingButton: {
        enabled: true,
        position: 0.5,
        disabledFloatingButtonPatterns: [],
        clickAction: "panel",
        locked: false,
        side: "right",
      },
      selectionToolbar: {
        enabled: true,
        disabledSelectionToolbarPatterns: [],
        opacity: 100,
        placement: "followDirection",
        features: {
          translate: {
            enabled: true,
            providerId: "google-default",
            shortcut: "Alt+T",
          },
        },
      },
      contextMenu: {
        enabled: true,
      },
      videoSubtitles: {
        enabled: true,
        platforms: {
          youtube: "off",
          xcom: "off",
          netflix: "off",
          bilibili: "off",
          udemy: "off",
          edx: "off",
        },
        providerId: "google-default",
        style: {
          displayMode: "bilingual",
          translationPosition: "above",
          main: {
            fontFamily: "system",
            fontScale: 100,
            color: "#FFFFFF",
            fontWeight: 400,
          },
          translation: {
            fontFamily: "system",
            fontScale: 100,
            color: "#FFFFFF",
            fontWeight: 400,
          },
          container: {
            backgroundOpacity: 75,
          },
          customCSS: null,
        },
        aiSegmentation: false,
        wordLookupActionId: "default-dictionary",
        pauseOnHover: false,
        requestQueueConfig: {
          capacity: 200,
          rate: 2,
          timeoutMs: 20000,
        },
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 4,
        },
        customPromptsConfig: {
          promptId: "default",
          patterns: [],
        },
        position: {
          percent: 10,
          anchor: "bottom",
        },
        toggleShortcut: "Alt+C",
      },
      inputTranslation: {
        enabled: true,
        providerId: "google-default",
        fromLang: "targetCode",
        toLang: "sourceCode",
        enableCycle: false,
        timeThreshold: 300,
      },
      siteControl: {
        mode: "blacklist",
        blacklistPatterns: [],
        whitelistPatterns: [],
      },
      languageDetection: {
        mode: "llm",
        providerId: "google-default",
      },
      uiLanguage: "auto",
      glossary: {
        enabled: true,
      },
      useOnlyMyKey: {
        enabled: true,
      },
    },
  },
  "prompt-token-migration-coverage": {
    description:
      "Covers legacy prompt token migration for translate, custom actions, and video subtitles",
    config: {
      translationHub: {
        enabled: true,
        shortcut: "Alt+Shift+H",
        selectedProviderIds: null,
        sourceCode: null,
        targetCode: null,
        promptId: "legacy-translate-prompt",
      },
      siteRules: {
        userRules: [],
        disabledBuiltInRules: [],
      },
      language: {
        sourceCode: "en",
        targetCode: "zh-Hans",
        level: "intermediate",
      },
      providersConfig: [
        {
          id: "jalapenocloud-default",
          name: "Jalapeno Cloud",
          description: "Enterprise-grade AI used by top teams — now made for you!",
          enabled: true,
          provider: "openai-compatible",
          baseURL: "https://api.jalapeno-cloud.ai/v1",
          providerOptions: {
            chat_template_kwargs: {
              thinking: false,
            },
          },
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "DeepSeek-V4-Flash",
          },
        },
        {
          id: "google-default",
          name: "Gemini",
          description: "Google's flagship AI models with advanced reasoning capabilities",
          enabled: true,
          provider: "google",
          apiKey: "goog-key",
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "gemini-2.5-pro",
          },
        },
        {
          id: "ifapi-default",
          name: "IF API",
          description: "GPT, Claude, Gemini and more, from 10% of list price",
          enabled: true,
          provider: "openai-compatible",
          baseURL: "https://cn.ifapi.org/v1",
          providerOptions: {
            reasoning_effort: "none",
          },
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "gpt-6-luna",
          },
        },
      ],
      pageTranslation: {
        enabled: true,
        providerId: "google-default",
        mode: "translationOnly",
        modeShortcut: "Alt+Shift+M",
        enableAIContentAware: false,
        node: {
          enabled: true,
          hotkey: "alt",
          shortcut: "Alt+Q",
          forceRetranslation: false,
        },
        page: {
          range: "all",
          translateTitle: true,
          autoTranslatePatterns: [],
          neverAutoTranslatePatterns: [],
          autoTranslateLanguages: [],
          shortcut: "Alt+B",
          preload: {
            margin: 1000,
            threshold: 0,
          },
          minCharactersPerNode: 0,
          minWordsPerNode: 0,
          enableTargetLanguageSkip: true,
          skipLanguages: [],
        },
        customPromptsConfig: {
          promptId: "legacy-translate-prompt",
          patterns: [
            {
              id: "legacy-translate-prompt",
              name: "Legacy Translate Prompt",
              systemPrompt:
                "Translate into {{targetLanguage}} with title {{webTitle}} and summary {{webSummary}}.",
              prompt:
                "Title: {{webTitle}}\nSummary: {{webSummary}}\nTranslate to {{targetLanguage}}:\n{{input}}",
            },
          ],
        },
        requestQueueConfig: {
          capacity: 200,
          rate: 2,
          timeoutMs: 20000,
        },
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 4,
        },
        translationNodeStyle: {
          preset: "default",
          isCustom: false,
          customCSS: null,
        },
      },
      floatingButton: {
        enabled: true,
        position: 0.5,
        disabledFloatingButtonPatterns: [],
        clickAction: "panel",
        locked: false,
        side: "right",
      },
      selectionToolbar: {
        enabled: true,
        disabledSelectionToolbarPatterns: [],
        opacity: 100,
        placement: "followDirection",
        features: {
          translate: {
            enabled: true,
            providerId: "google-default",
            shortcut: "Alt+T",
          },
        },
      },
      contextMenu: {
        enabled: true,
      },
      videoSubtitles: {
        enabled: true,
        platforms: {
          youtube: "off",
          xcom: "off",
          netflix: "off",
          bilibili: "off",
          udemy: "off",
          edx: "off",
        },
        providerId: "google-default",
        style: {
          displayMode: "bilingual",
          translationPosition: "above",
          main: {
            fontFamily: "system",
            fontScale: 100,
            color: "#FFFFFF",
            fontWeight: 400,
          },
          translation: {
            fontFamily: "system",
            fontScale: 100,
            color: "#FFFFFF",
            fontWeight: 400,
          },
          container: {
            backgroundOpacity: 75,
          },
          customCSS: null,
        },
        aiSegmentation: false,
        wordLookupActionId: "default-dictionary",
        pauseOnHover: false,
        requestQueueConfig: {
          capacity: 200,
          rate: 2,
          timeoutMs: 20000,
        },
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 4,
        },
        customPromptsConfig: {
          promptId: "legacy-subtitles-prompt",
          patterns: [
            {
              id: "legacy-subtitles-prompt",
              name: "Legacy Subtitles Prompt",
              systemPrompt:
                "Translate subtitles into {{targetLanguage}} with {{webTitle}} and {{videoSummary}} as context.",
              prompt:
                "Title: {{webTitle}}\nSummary: {{videoSummary}}\nTranslate to {{targetLanguage}}:\n{{input}}",
            },
          ],
        },
        position: {
          percent: 10,
          anchor: "bottom",
        },
        toggleShortcut: "Alt+C",
      },
      inputTranslation: {
        enabled: true,
        providerId: "google-default",
        fromLang: "targetCode",
        toLang: "sourceCode",
        enableCycle: false,
        timeThreshold: 300,
      },
      siteControl: {
        mode: "blacklist",
        blacklistPatterns: [],
        whitelistPatterns: [],
      },
      languageDetection: {
        mode: "basic",
        providerId: "google-default",
      },
      uiLanguage: "auto",
      glossary: {
        enabled: true,
      },
      useOnlyMyKey: {
        enabled: true,
      },
    },
  },
  "default-dictionary-wording": {
    description: "Renames dictionary wording from context to paragraphs",
    config: {
      translationHub: {
        enabled: true,
        shortcut: "Alt+Shift+H",
        selectedProviderIds: null,
        sourceCode: null,
        targetCode: null,
        promptId: "default",
      },
      siteRules: {
        userRules: [],
        disabledBuiltInRules: [],
      },
      language: {
        sourceCode: "en",
        targetCode: "zh-Hans",
        level: "intermediate",
      },
      providersConfig: [
        {
          id: "jalapenocloud-default",
          name: "Jalapeno Cloud",
          description: "Enterprise-grade AI used by top teams — now made for you!",
          enabled: true,
          provider: "openai-compatible",
          baseURL: "https://api.jalapeno-cloud.ai/v1",
          providerOptions: {
            chat_template_kwargs: {
              thinking: false,
            },
          },
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "DeepSeek-V4-Flash",
          },
        },
        {
          id: "google-default",
          name: "Gemini",
          description: "Google's flagship AI models with advanced reasoning capabilities",
          enabled: true,
          provider: "google",
          apiKey: "goog-key",
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "gemini-2.5-pro",
          },
        },
        {
          id: "ifapi-default",
          name: "IF API",
          description: "GPT, Claude, Gemini and more, from 10% of list price",
          enabled: true,
          provider: "openai-compatible",
          baseURL: "https://cn.ifapi.org/v1",
          providerOptions: {
            reasoning_effort: "none",
          },
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "gpt-6-luna",
          },
        },
      ],
      pageTranslation: {
        enabled: true,
        providerId: "google-default",
        mode: "translationOnly",
        modeShortcut: "Alt+Shift+M",
        enableAIContentAware: false,
        node: {
          enabled: true,
          hotkey: "alt",
          shortcut: "Alt+Q",
          forceRetranslation: false,
        },
        page: {
          range: "all",
          translateTitle: true,
          autoTranslatePatterns: [],
          neverAutoTranslatePatterns: [],
          autoTranslateLanguages: [],
          shortcut: "Alt+B",
          preload: {
            margin: 1000,
            threshold: 0,
          },
          minCharactersPerNode: 0,
          minWordsPerNode: 0,
          enableTargetLanguageSkip: true,
          skipLanguages: [],
        },
        customPromptsConfig: {
          promptId: "default",
          patterns: [],
        },
        requestQueueConfig: {
          capacity: 200,
          rate: 2,
          timeoutMs: 20000,
        },
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 4,
        },
        translationNodeStyle: {
          preset: "default",
          isCustom: false,
          customCSS: null,
        },
      },
      floatingButton: {
        enabled: true,
        position: 0.5,
        disabledFloatingButtonPatterns: [],
        clickAction: "panel",
        locked: false,
        side: "right",
      },
      selectionToolbar: {
        enabled: true,
        disabledSelectionToolbarPatterns: [],
        opacity: 100,
        placement: "followDirection",
        features: {
          translate: {
            enabled: true,
            providerId: "google-default",
            shortcut: "Alt+T",
          },
        },
      },
      contextMenu: {
        enabled: true,
      },
      videoSubtitles: {
        enabled: true,
        platforms: {
          youtube: "off",
          xcom: "off",
          netflix: "off",
          bilibili: "off",
          udemy: "off",
          edx: "off",
        },
        providerId: "google-default",
        style: {
          displayMode: "bilingual",
          translationPosition: "above",
          main: {
            fontFamily: "system",
            fontScale: 100,
            color: "#FFFFFF",
            fontWeight: 400,
          },
          translation: {
            fontFamily: "system",
            fontScale: 100,
            color: "#FFFFFF",
            fontWeight: 400,
          },
          container: {
            backgroundOpacity: 75,
          },
          customCSS: null,
        },
        aiSegmentation: false,
        wordLookupActionId: "default-dictionary",
        pauseOnHover: false,
        requestQueueConfig: {
          capacity: 200,
          rate: 2,
          timeoutMs: 20000,
        },
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 4,
        },
        customPromptsConfig: {
          promptId: "default",
          patterns: [],
        },
        position: {
          percent: 10,
          anchor: "bottom",
        },
        toggleShortcut: "Alt+C",
      },
      inputTranslation: {
        enabled: true,
        providerId: "google-default",
        fromLang: "targetCode",
        toLang: "sourceCode",
        enableCycle: false,
        timeThreshold: 300,
      },
      siteControl: {
        mode: "blacklist",
        blacklistPatterns: [],
        whitelistPatterns: [],
      },
      languageDetection: {
        mode: "basic",
        providerId: "google-default",
      },
      uiLanguage: "auto",
      glossary: {
        enabled: true,
      },
      useOnlyMyKey: {
        enabled: true,
      },
    },
  },
  "custom-action-with-custom-layout": {
    description:
      "v103 only: a custom action with a hand-written layout using bracket refs, CJK field names and an escaped %",
    config: {
      translationHub: {
        enabled: true,
        shortcut: "Alt+Shift+H",
        selectedProviderIds: null,
        sourceCode: null,
        targetCode: null,
        promptId: "default",
      },
      siteRules: {
        userRules: [],
        disabledBuiltInRules: [],
      },
      language: {
        sourceCode: "en",
        targetCode: "zh-Hans",
        level: "intermediate",
      },
      providersConfig: [
        {
          id: "jalapenocloud-default",
          name: "Jalapeno Cloud",
          description: "Enterprise-grade AI used by top teams — now made for you!",
          enabled: true,
          provider: "openai-compatible",
          baseURL: "https://api.jalapeno-cloud.ai/v1",
          providerOptions: {
            chat_template_kwargs: {
              thinking: false,
            },
          },
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "DeepSeek-V4-Flash",
          },
        },
        {
          id: "google-default",
          name: "Gemini",
          description: "Google's flagship AI models with advanced reasoning capabilities",
          enabled: true,
          provider: "google",
          apiKey: "goog-key",
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "gemini-2.5-pro",
          },
        },
        {
          id: "ifapi-default",
          name: "IF API",
          description: "GPT, Claude, Gemini and more, from 10% of list price",
          enabled: true,
          provider: "openai-compatible",
          baseURL: "https://cn.ifapi.org/v1",
          providerOptions: {
            reasoning_effort: "none",
          },
          model: {
            model: "use-custom-model",
            isCustomModel: true,
            customModel: "gpt-6-luna",
          },
        },
      ],
      pageTranslation: {
        enabled: true,
        providerId: "google-default",
        mode: "translationOnly",
        modeShortcut: "Alt+Shift+M",
        enableAIContentAware: false,
        node: {
          enabled: true,
          hotkey: "alt",
          shortcut: "Alt+Q",
          forceRetranslation: false,
        },
        page: {
          range: "all",
          translateTitle: true,
          autoTranslatePatterns: [],
          neverAutoTranslatePatterns: [],
          autoTranslateLanguages: [],
          shortcut: "Alt+B",
          preload: {
            margin: 1000,
            threshold: 0,
          },
          minCharactersPerNode: 0,
          minWordsPerNode: 0,
          enableTargetLanguageSkip: true,
          skipLanguages: [],
        },
        customPromptsConfig: {
          promptId: "default",
          patterns: [],
        },
        requestQueueConfig: {
          capacity: 200,
          rate: 2,
          timeoutMs: 20000,
        },
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 4,
        },
        translationNodeStyle: {
          preset: "default",
          isCustom: false,
          customCSS: null,
        },
      },
      floatingButton: {
        enabled: true,
        position: 0.5,
        disabledFloatingButtonPatterns: [],
        clickAction: "panel",
        locked: false,
        side: "right",
      },
      selectionToolbar: {
        enabled: true,
        disabledSelectionToolbarPatterns: [],
        opacity: 100,
        placement: "followDirection",
        features: {
          translate: {
            enabled: true,
            providerId: "google-default",
            shortcut: "Alt+T",
          },
        },
      },
      contextMenu: {
        enabled: true,
      },
      videoSubtitles: {
        enabled: true,
        platforms: {
          youtube: "off",
          xcom: "off",
          netflix: "off",
          bilibili: "off",
          udemy: "off",
          edx: "off",
        },
        providerId: "google-default",
        style: {
          displayMode: "bilingual",
          translationPosition: "above",
          main: {
            fontFamily: "system",
            fontScale: 100,
            color: "#FFFFFF",
            fontWeight: 400,
          },
          translation: {
            fontFamily: "system",
            fontScale: 100,
            color: "#FFFFFF",
            fontWeight: 400,
          },
          container: {
            backgroundOpacity: 75,
          },
          customCSS: null,
        },
        aiSegmentation: false,
        wordLookupActionId: "default-dictionary",
        pauseOnHover: false,
        requestQueueConfig: {
          capacity: 200,
          rate: 2,
          timeoutMs: 20000,
        },
        batchQueueConfig: {
          maxCharactersPerBatch: 1000,
          maxItemsPerBatch: 4,
        },
        customPromptsConfig: {
          promptId: "default",
          patterns: [],
        },
        position: {
          percent: 10,
          anchor: "bottom",
        },
        toggleShortcut: "Alt+C",
      },
      inputTranslation: {
        enabled: true,
        providerId: "google-default",
        fromLang: "targetCode",
        toLang: "sourceCode",
        enableCycle: false,
        timeThreshold: 300,
      },
      siteControl: {
        mode: "blacklist",
        blacklistPatterns: [],
        whitelistPatterns: [],
      },
      languageDetection: {
        mode: "basic",
        providerId: "google-default",
      },
      uiLanguage: "auto",
      glossary: {
        enabled: true,
      },
      useOnlyMyKey: {
        enabled: true,
      },
    },
  },
}
