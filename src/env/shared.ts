import { z } from "zod"

type RawEnvValue = string | boolean | undefined
export type RawExtensionEnv = Record<string, RawEnvValue>

const rawBooleanSchema = z
  .union([z.stringbool({ truthy: ["true"], falsy: ["false"] }), z.boolean()])
  .optional()

/**
 * This build talks to no Read Frog server, so there is no official API URL,
 * no official website URL and no auth cookie domain to configure. The env
 * surface is empty on purpose: a build needs no `.env`, and there is nothing
 * here that could point a request at a hosted service.
 */
export function isLocalPackagesEnabled(rawEnv: RawExtensionEnv) {
  return rawBooleanSchema.parse(rawEnv.WXT_USE_LOCAL_PACKAGES) ?? false
}

// With local packages, the aliased layout engine source lives in the monorepo
// and imports these (its peer dependencies) from there. Vite must resolve them
// from here instead, or the bundle and the tests get a second React or
// CodeMirror.
export const LOCAL_PACKAGES_DEDUPE = [
  "react",
  "react-dom",
  "liquidjs",
  "dompurify",
  "morphdom",
  "@codemirror/lang-liquid",
  "@codemirror/lint",
  "@codemirror/state",
  "@codemirror/view",
]

export function resolveExtensionEnv(rawEnv: RawExtensionEnv) {
  return { ...rawEnv }
}

export function createExtensionClientEnvSchema() {
  return {
    WXT_USE_LOCAL_PACKAGES: rawBooleanSchema,
    WXT_MONOREPO_PATH: z.string().optional(),
    WXT_SKIP_ENV_VALIDATION: rawBooleanSchema,
  } satisfies Record<string, z.ZodType>
}
