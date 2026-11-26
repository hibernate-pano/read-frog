import { createEnv } from "@t3-oss/env-core"
import { createExtensionClientEnvSchema, resolveExtensionEnv } from "./shared"

/**
 * The env surface is empty of hosted-service settings: this build needs no
 * `.env`, no API key of the upstream's and no client id. Everything it talks
 * to is the user's own endpoint, configured in the options page.
 */
const extensionClientEnvSchema = createExtensionClientEnvSchema()

export const env = createEnv({
  clientPrefix: "WXT_",
  client: extensionClientEnvSchema,
  runtimeEnv: resolveExtensionEnv(import.meta.env),
  emptyStringAsUndefined: true,
})
