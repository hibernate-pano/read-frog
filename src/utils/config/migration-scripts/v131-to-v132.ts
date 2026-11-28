/**
 * Migration script from v131 to v132
 * - This build talks to no Read Frog server, so every provider is the user's
 *   own endpoint, of one of four kinds: `openai-compatible`, `anthropic`,
 *   `google`, `ollama`. Every other stored provider is converted or dropped:
 *   - `openai` / `deepseek` / `openrouter` / `siliconflow` / and every other
 *     endpoint that speaks the OpenAI chat-completions API becomes
 *     `openai-compatible`, keeping its id, name, base URL, key and model. This
 *     is what keeps a configured provider working instead of resetting it.
 *   - `anthropic`, `google` and `ollama` keep their kind; only the model shape
 *     changes (this build always uses a custom model id).
 *   - Machine-translation services (`google-translate`,
 *     `microsoft-translate`, `deepl`, `deeplx`) and providers whose protocol
 *     this build cannot speak (`azure`, `bedrock`, `replicate`,
 *     `open-responses`) are dropped: there is no local equivalent.
 *   - The two sponsor provider kinds upstream shipped are deliberately absent
 *     from the OpenAI-protocol set above, so entries of those kinds are dropped
 *     whole rather than repointed. Rewriting one to a default base URL would
 *     send the user's key somewhere they never configured.
 *   Every provider entry is rebuilt from a field whitelist, because the v132
 *   schemas are strict and reject the fields v131 allowed (`reasoning`, a
 *   non-custom model, …).
 * - Removed config sections are deleted: `tts` (TTS playback), `customActions`
 *   (custom AI actions), `builtInAi` (the hosted Built-in AI), `betaExperience`
 *   and `sideContent` (the side panel). `siteRules` is kept: the built-in rules
 *   still ship and still filter the DOM, so the rules a user wrote and the
 *   built-in ones they disabled must not silently come back.
 * - `selectionToolbar` loses everything but the minimal selection overlay:
 *   `order`, `unpinned`, `noteSuggestion`, `customActions`, `annotation`,
 *   `builtInActions`, and the `speak` feature.
 * - Every stored provider reference that now names a provider which no longer
 *   exists is reset to a provider this build has: page translation, video
 *   subtitles, input translation, language detection, the selection toolbar's
 *   translate feature, and the translation hub's selected provider ids.
 * - `useOnlyMyKey` is added, switched on.
 *
 * Idempotent: a config already in v132 shape is returned by identity.
 *
 * IMPORTANT: The provider names and defaults are hardcoded inline. Migration
 * scripts are frozen snapshots - never import constants, helpers, or shared
 * types.
 */

const LOCAL_PROVIDER_TYPES = ["openai-compatible", "anthropic", "google", "ollama"] as const

/** Stored provider kinds that are the same OpenAI chat-completions API behind a different name. */
const OPENAI_PROTOCOL_PROVIDER_TYPES = new Set([
  "openai",
  "deepseek",
  "xai",
  "atlascloud",
  "openrouter",
  "minimax",
  "siliconflow",
  "tensdaq",
  "volcengine",
  "groq",
  "deepinfra",
  "mistral",
  "togetherai",
  "cohere",
  "fireworks",
  "cerebras",
  "perplexity",
  "alibaba",
  "moonshotai",
  "huggingface",
])

/** The base URL to fall back on when a converted entry stored none. */
const FALLBACK_BASE_URLS: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  siliconflow: "https://api.siliconflow.cn/v1",
}

const DEFAULT_OPENAI_COMPATIBLE_BASE_URL = "https://api.deepseek.com/v1"

/** The provider a fresh install ships enabled, and the one every reset reference lands on. */
const FALLBACK_PROVIDER_ID = "openai-compatible-default"
const FALLBACK_PROVIDER_NAME = "OpenAI Compatible"
const FALLBACK_MODEL = "deepseek-chat"

const REMOVED_SECTIONS = [
  "tts",
  "customActions",
  "builtInAi",
  "betaExperience",
  "sideContent",
] as const

/** The keys every provider entry may keep; anything else would fail the strict v132 schemas. */
const PROVIDER_FIELD_KEYS = [
  "id",
  "name",
  "description",
  "enabled",
  "provider",
  "apiKey",
  "baseURL",
  "temperature",
  "providerOptions",
  "headers",
] as const

const SELECTION_TOOLBAR_KEYS = [
  "enabled",
  "disabledSelectionToolbarPatterns",
  "opacity",
  "placement",
] as const

function isPlainObject(value: unknown): value is Record<string, any> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0
}

/**
 * The model id an entry asked for, whichever shape v131 stored it in. This
 * build has no model list: the id is always a custom one.
 */
function storedModelId(provider: Record<string, any>): string | null {
  const model = provider.model
  if (typeof model === "string" && model && model !== "use-custom-model") {
    return model
  }
  if (isPlainObject(model)) {
    if (isString(model.customModel)) return model.customModel
    if (isString(model.model) && model.model !== "use-custom-model") return model.model
  }
  return null
}

function buildModel(customModel: string | null) {
  return { model: "use-custom-model", isCustomModel: true, customModel }
}

function buildBaseEntry(provider: Record<string, any>) {
  const entry: Record<string, unknown> = {}
  for (const key of PROVIDER_FIELD_KEYS) {
    if (provider[key] !== undefined) {
      entry[key] = provider[key]
    }
  }
  return entry
}

/**
 * One stored provider as this build can hold it, or null when it cannot hold it
 * at all.
 */
function migrateProvider(provider: unknown): Record<string, any> | null {
  if (!isPlainObject(provider) || !isString(provider.id) || !isString(provider.name)) {
    return null
  }
  if (typeof provider.provider !== "string") {
    return null
  }

  const entry = buildBaseEntry(provider)
  const modelId = storedModelId(provider)

  if ((LOCAL_PROVIDER_TYPES as readonly string[]).includes(provider.provider)) {
    return { ...entry, provider: provider.provider, model: buildModel(modelId) }
  }

  if (OPENAI_PROTOCOL_PROVIDER_TYPES.has(provider.provider)) {
    const baseURL =
      (isString(provider.baseURL) && provider.baseURL) ||
      FALLBACK_BASE_URLS[provider.provider] ||
      DEFAULT_OPENAI_COMPATIBLE_BASE_URL
    return {
      ...entry,
      provider: "openai-compatible",
      baseURL,
      model: buildModel(modelId),
    }
  }

  return null
}

function migrateProvidersConfig(providersConfig: unknown): unknown {
  if (!Array.isArray(providersConfig)) {
    return providersConfig
  }

  const seenIds = new Set<string>()
  const seenNames = new Set<string>()
  const migrated: Record<string, any>[] = []
  let changed = false

  for (const provider of providersConfig) {
    const next = migrateProvider(provider)
    if (!next) {
      changed = true
      continue
    }
    if (seenIds.has(next.id)) {
      changed = true
      continue
    }

    let name = next.name
    if (seenNames.has(name)) {
      let suffix = 2
      while (seenNames.has(`${next.name} (${suffix})`)) suffix += 1
      name = `${next.name} (${suffix})`
    }
    seenIds.add(next.id)
    seenNames.add(name)
    if (name !== next.name) {
      changed = true
    }

    const renamed = name === next.name ? next : { ...next, name }
    if (JSON.stringify(renamed) !== JSON.stringify(provider)) {
      changed = true
    }
    migrated.push(renamed)
  }

  if (migrated.length === 0) {
    // Every stored provider was one this build cannot hold. Without an enabled
    // translate provider the config fails its own schema and the user's
    // settings are wiped on the next start, so ship the default one.
    changed = true
    migrated.push({
      id: FALLBACK_PROVIDER_ID,
      name: FALLBACK_PROVIDER_NAME,
      enabled: true,
      provider: "openai-compatible",
      baseURL: DEFAULT_OPENAI_COMPATIBLE_BASE_URL,
      model: buildModel(FALLBACK_MODEL),
    })
  } else if (!migrated.some((provider) => provider.enabled)) {
    // The schema asks for an enabled provider; a stored config whose only
    // enabled provider was dropped would otherwise fail and reset.
    changed = true
    migrated[0]!.enabled = true
  }

  return changed ? migrated : providersConfig
}

/** The provider every stale reference should point at: the first enabled one, else the first. */
function pickFallbackProviderId(providersConfig: Record<string, any>[]): string {
  const enabled = providersConfig.find((provider) => provider.enabled)
  return enabled?.id ?? providersConfig[0]?.id ?? FALLBACK_PROVIDER_ID
}

/** `holder` with its `providerId` reset when it names a provider this build no longer has. */
function resetProviderIdHolder(
  holder: unknown,
  validIds: Set<string>,
  fallbackId: string,
): unknown {
  if (!isPlainObject(holder) || !isString(holder.providerId)) {
    return holder
  }
  if (validIds.has(holder.providerId)) {
    return holder
  }
  return { ...holder, providerId: fallbackId }
}

function migrateSelectionToolbar(
  selectionToolbar: unknown,
  validIds: Set<string>,
  fallbackId: string,
): unknown {
  if (!isPlainObject(selectionToolbar)) {
    return selectionToolbar
  }

  const next: Record<string, unknown> = {}
  for (const key of SELECTION_TOOLBAR_KEYS) {
    if (selectionToolbar[key] !== undefined) {
      next[key] = selectionToolbar[key]
    }
  }

  const translate = isPlainObject(selectionToolbar.features)
    ? selectionToolbar.features.translate
    : undefined
  if (isPlainObject(translate)) {
    next.features = {
      translate: resetProviderIdHolder(translate, validIds, fallbackId),
    }
  }

  // Identity matters: an already-migrated toolbar must come back as the same
  // object, or a second run would report a change that is not there.
  if (isSameShape(selectionToolbar, next)) {
    return selectionToolbar
  }
  return next
}

/**
 * Whether `next` says exactly what `original` says. Compared by value, because
 * the rebuild always makes fresh objects for the nested parts: an identity
 * check would report a change on every run and break idempotency.
 */
function isSameShape(original: Record<string, unknown>, next: Record<string, unknown>): boolean {
  return JSON.stringify(original) === JSON.stringify(next)
}

function migrateTranslationHub(
  translationHub: unknown,
  validIds: Set<string>,
  fallbackId: string,
): unknown {
  if (!isPlainObject(translationHub)) {
    return translationHub
  }
  const selectedProviderIds = translationHub.selectedProviderIds
  if (!Array.isArray(selectedProviderIds)) {
    return translationHub
  }

  // A hub whose every selection was dropped starts on the fallback provider
  // rather than on no card at all.
  const kept = [
    ...new Set(
      selectedProviderIds
        .filter((id: unknown) => typeof id === "string")
        .map((id: string) => (validIds.has(id) ? id : fallbackId)),
    ),
  ]
  if (kept.length === 0) {
    kept.push(fallbackId)
  }

  if (
    kept.length === selectedProviderIds.length &&
    kept.every((id, index) => id === selectedProviderIds[index])
  ) {
    return translationHub
  }
  return { ...translationHub, selectedProviderIds: kept }
}

export function migrate(oldConfig: any): any {
  if (!isPlainObject(oldConfig)) {
    return oldConfig
  }

  const next: Record<string, unknown> = { ...oldConfig }
  let changed = false
  const assign = (key: string, value: unknown) => {
    if (value !== oldConfig[key]) {
      next[key] = value
      changed = true
    }
  }

  for (const key of REMOVED_SECTIONS) {
    if (key in next) {
      delete next[key]
      changed = true
    }
  }

  const providersConfig = migrateProvidersConfig(oldConfig.providersConfig)
  assign("providersConfig", providersConfig)

  const validProviders: Record<string, any>[] = Array.isArray(providersConfig)
    ? providersConfig
    : []
  const validIds = new Set(validProviders.map((provider) => provider.id))
  const fallbackId = pickFallbackProviderId(validProviders)

  for (const key of [
    "pageTranslation",
    "videoSubtitles",
    "inputTranslation",
    "languageDetection",
  ]) {
    assign(key, resetProviderIdHolder(oldConfig[key], validIds, fallbackId))
  }
  assign(
    "selectionToolbar",
    migrateSelectionToolbar(oldConfig.selectionToolbar, validIds, fallbackId),
  )
  assign("translationHub", migrateTranslationHub(oldConfig.translationHub, validIds, fallbackId))

  if (!isPlainObject(next.useOnlyMyKey)) {
    next.useOnlyMyKey = { enabled: true }
    changed = true
  }

  return changed ? next : oldConfig
}
