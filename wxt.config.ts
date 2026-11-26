import ViteYaml from "@modyfi/vite-plugin-yaml"
import { defineConfig } from "wxt"
import { escapeNoncharactersPlugin } from "./scripts/escape-noncharacters"

// entrypoints/content-runtime, the ES module behind every page's content scripts
const CONTENT_RUNTIME_NAME = "content-runtime"

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: "src",
  imports: false,
  modules: ["@wxt-dev/module-react", "@wxt-dev/i18n/module"],
  manifestVersion: 3,
  // Chrome only. The Firefox and Edge branches this fork inherited are gone:
  // one build target, one manifest shape.
  browser: "chrome",
  manifest: ({ mode, browser }) => ({
    name: "__MSG_extName__",
    description: "__MSG_extDescription__",
    default_locale: "en",
    // Fixed extension ID for development
    ...(mode === "development" &&
      browser === "chrome" && {
        key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAw2KhiXO2vySZtPu5pNSbyKhYavh8Be7gXmCZt8aJf6tQ/L3JK0qzL+3JSc/o20td3Jw+B2Dcw+EI93NAZr24xKnTNXQiJpuIuHb8xLXD0Ra/HrTVi4TJIhPdESogoG4uL6CD/F3TxfZJ2trX4Bt9cdAw1RGGeU+xU0g+YFfEka4ZUCpFAmTEw9H3/DU+nCp8yGaJWyiVgCTcFe38GZKEPt0iMJkTw956wz/iiafLx0pNG/RaztG9cAPoQOD2+SMFaeQ+b/G4OG17TYhzb09AhNBl6zSJ3jTKHSwuedCFwCce8Q/EchJfQZv71mjAE97bzwvkDYPCLj31Z5FE8HntMwIDAQAB",
      }),
    permissions: [
      "storage",
      // The glossary is the only user-authored, non-regenerable data the
      // extension stores locally. Without this, IndexedDB is "best-effort" and
      // the browser may evict it under disk pressure — fine for the translation
      // caches, data loss for a term list the user typed by hand. It also lifts
      // the 10 MB quota the 20,000-term cap would otherwise sit close to.
      "unlimitedStorage",
      "tabs",
      "alarms",
      "contextMenus",
      "scripting",
      "webNavigation",
    ],
    host_permissions: [
      "*://*/*", // Required for scripting.executeScript in any frame
    ],
    // Allow images/SVGs referenced by content-script UI <img> tags to be loaded from
    // extension URLs on regular pages.
    web_accessible_resources: [
      {
        resources: ["assets/*.png", "assets/*.svg", "assets/*.webp"],
        matches: ["*://*/*", "file:///*"],
      },
      // The shared content runtime the loader content script imports, and its
      // chunks. No `use_dynamic_url`: Chrome 130 and 131 block a content
      // script's import() of a dynamic URL with the content script CSP
      // (crbug.com/363027634, fixed in 132), so nothing would load there. The
      // chunks couldn't use one anyway, since Chrome resolves a module's
      // relative imports against the extension's static id.
      {
        resources: [`${CONTENT_RUNTIME_NAME}.js`, `${CONTENT_RUNTIME_NAME}/*`],
        matches: ["*://*/*", "file:///*"],
      },
    ],
  }),
  zip: {
    includeSources: ["**/*"],
    excludeSources: ["docs/**/*", "assets/**/*", "repos/**/*", "readmes/**/*"],
  },
  hooks: {
    "vite:build:extendConfig": (entrypoints, viteConfig) => {
      const entrypoint = entrypoints.length === 1 ? entrypoints[0] : undefined
      if (entrypoint?.type === "unlisted-script" && entrypoint.name === CONTENT_RUNTIME_NAME) {
        // WXT builds every script as one IIFE. The content runtime is imported
        // as an ES module instead, so it can leave code (such as the locales
        // it doesn't use) in chunks that load when needed.
        if (viteConfig.build?.lib) viteConfig.build.lib.formats = ["es"]
        const output = viteConfig.build?.rollupOptions?.output
        for (const outputOptions of Array.isArray(output) ? output : output ? [output] : []) {
          outputOptions.chunkFileNames = `${CONTENT_RUNTIME_NAME}/[name]-[hash].js`
          outputOptions.assetFileNames = "assets/[name]-[hash].[ext]"
          // Vite keeps whitespace and pure annotations in ES library output for
          // the bundlers that would consume it; nothing bundles this one again.
          if (viteConfig.build?.minify !== false) {
            outputOptions.minify = true
            outputOptions.comments = false
          }
        }
        return
      }
      if (entrypoint?.type !== "content-script") return

      // Chrome loads a content script file only if it holds no Unicode
      // noncharacter, which Temml's lexer has (see escape-noncharacters).
      viteConfig.plugins = [...(viteConfig.plugins ?? []), escapeNoncharactersPlugin()]

      const output = viteConfig.build?.rollupOptions?.output
      if (!output) return

      for (const outputOptions of Array.isArray(output) ? output : [output]) {
        outputOptions.assetFileNames = (assetInfo) =>
          assetInfo.names.some((name) => name.endsWith(".css"))
            ? `content-scripts/${entrypoint.name}.[ext]`
            : "assets/[name]-[hash].[ext]"
      }
    },
  },
  dev: {
    server: {
      // Prefer 3333 over WXT's default 3000 while still allowing WXT to pick
      // another open port when 3333 is already taken.
      port: 3333,
      strictPort: false,
    },
  },
  // WXT requires `vite` to be a function: it calls it with the config env and
  // merges what it returns. An object literal here fails the build outright.
  vite: () => ({
    plugins: [
      // Lets the runtime i18next facade (src/utils/i18n) `import` the `src/locales/*.yml`
      // files as JS objects so i18next can bundle them for runtime language switching.
      //
      // This does NOT replace `@wxt-dev/i18n/module` (still registered in `modules` above).
      // That module reads the same .yml files via its own fs-based mechanism — a separate
      // path from this Vite `import` — and is kept ONLY for two build-time jobs it still owns:
      //   1. Emitting `_locales/*/messages.json`, which the browser uses to localize the
      //      manifest `__MSG_extName__` / `__MSG_extDescription__` below. That is chosen by
      //      the browser UI language at load time and is NOT runtime-switchable (platform
      //      constraint), so it stays with @wxt-dev/i18n.
      //   2. Generating the `#i18n` key types (.wxt/i18n/structure.d.ts) that the facade
      //      reuses for autocomplete/type-checking at every `i18n.t('key')` call site.
      // Runtime UI string lookup itself no longer goes through @wxt-dev/i18n.
      ViteYaml(),
    ],
  }),
})
