// @vitest-environment jsdom

import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import process from "node:process"
import { render } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

// This file exercises the real offline component and the real icon data, not the
// inert mock from vitest.setup.ts.
vi.unmock("@iconify/react/offline")

const { Icon } = await import("@iconify/react/offline")
const { BUNDLED_ICON_NAMES, registerBundledIcons } = await import("../bundled-icons")

registerBundledIcons()

const SRC_DIR = join(process.cwd(), "src")

function walkSourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir)) {
    if (entry === "__tests__" || entry === "node_modules") continue
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) {
      files.push(...walkSourceFiles(path))
    } else if (/\.(?:ts|tsx)$/.test(entry)) {
      files.push(path)
    }
  }
  return files
}

/**
 * The icon names the UI asks for: `<Icon icon="tabler:x">`, a ternary inside the
 * prop, or a prop such as `<SelectionToolbarTitleContent icon="ri:translate">`
 * that ends up on an `<Icon>`. An `<Icon>` whose `icon` prop is a bare variable
 * is reported separately so it cannot silently escape the scan.
 */
function scanIconProps(
  files: string[],
  readSource: (file: string) => string = (file) => readFileSync(file, "utf8"),
) {
  const names = new Map<string, string>()
  const dynamicFiles = new Set<string>()
  for (const file of files) {
    const source = readSource(file)
    const relativePath = relative(SRC_DIR, file)
    for (const match of source.matchAll(/\bicon=(\{[^}]*\}|"[^"]*"|'[^']*')/g)) {
      const value = match[1]!
      for (const literal of value.matchAll(/["']([a-z0-9-]+:[a-z0-9-]+)["']/g)) {
        names.set(literal[1]!, relativePath)
      }
    }
    for (const tag of source.matchAll(/<Icon\b[\s\S]*?>/g)) {
      if (/\bicon=\{\s*[a-zA-Z_$][\w$]*\s*\}/.test(tag[0])) {
        dynamicFiles.add(relativePath)
      }
    }
  }
  return { names, dynamicFiles }
}

/** Files allowed to take an icon name from a prop instead of a literal. */
const DYNAMIC_ICON_ALLOWLIST = new Set<string>()

/** The Iconify CDN host, assembled so this guard is not its own search hit. */
const ICONIFY_CDN_HOST = ["iconify", "design"].join(".")

describe("bundled icons", () => {
  it("registers every icon the UI names, so the offline component can draw it", () => {
    for (const name of BUNDLED_ICON_NAMES) {
      const { container, unmount } = render(<Icon icon={name} />)
      expect(container.querySelector("svg")).not.toBeNull()
      unmount()
    }
  })

  // Adding `<Icon icon="tabler:new-thing">` without adding its data must fail
  // here rather than render a blank square on a user's screen.
  it("covers every icon literal in the source", () => {
    const { names } = scanIconProps(walkSourceFiles(SRC_DIR))
    expect(names.size).toBeGreaterThan(0)
    for (const [name] of names) {
      expect(BUNDLED_ICON_NAMES).toContain(name)
    }
  })

  // The allowlist is empty, so the guard below asserts nothing when the scan
  // finds no dynamic icon at all. Synthetic source proves the scan can still
  // find one, without adding a fake file to the repository.
  it("detects a dynamically named icon (positive control for the scan)", () => {
    const syntheticPath = join(SRC_DIR, "synthetic-dynamic-icon.tsx")
    const syntheticSource = `
      export function Example({ iconName }: { iconName: string }) {
        return <Icon icon={iconName} />
      }
    `

    const { dynamicFiles } = scanIconProps([syntheticPath], () => syntheticSource)

    expect(dynamicFiles.size).toBeGreaterThanOrEqual(1)
    expect(dynamicFiles.has("synthetic-dynamic-icon.tsx")).toBe(true)
  })

  it("has no icon name that escapes the literal scan", () => {
    const { dynamicFiles } = scanIconProps(walkSourceFiles(SRC_DIR))
    for (const file of dynamicFiles) {
      expect(DYNAMIC_ICON_ALLOWLIST.has(file)).toBe(true)
    }
  })

  it("never reaches the network for an icon it does not have", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")

    const { container } = render(<Icon icon="tabler:not-bundled-on-purpose" />)

    expect(container.querySelector("svg")).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it("imports the offline entrypoint, never the API-backed one", () => {
    for (const file of walkSourceFiles(SRC_DIR)) {
      const source = readFileSync(file, "utf8")
      expect(source).not.toMatch(/from\s+["']@iconify\/react["']/)
      expect(source).not.toContain(ICONIFY_CDN_HOST)
    }
    expect(readFileSync(join(process.cwd(), "package.json"), "utf8")).not.toContain(
      ICONIFY_CDN_HOST,
    )
  })
})
