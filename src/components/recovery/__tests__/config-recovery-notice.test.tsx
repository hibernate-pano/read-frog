// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ConfigRecoveryNotice } from "../config-recovery-notice"

const NOTICE_KEY = "local:configRecoveryNotice"

const { memory, storageMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>()
  return {
    memory: store,
    storageMock: {
      getItem: vi.fn<(key: string) => Promise<unknown>>(async (key) => store.get(key) ?? null),
      setItem: vi.fn<(key: string, value: unknown) => Promise<void>>(async (key, value) => {
        store.set(key, value)
      }),
      removeItem: vi.fn<(key: string) => Promise<void>>(async (key) => {
        store.delete(key)
      }),
      watch: vi.fn<() => () => void>(() => () => {}),
    },
  }
})

vi.mock("#imports", () => ({ storage: storageMock }))
vi.mock("wxt/utils/storage", () => ({ storage: storageMock }))
vi.mock("file-saver", () => ({ saveAs: vi.fn<(data: Blob, filename?: string) => void>() }))
// Keep the substitution in the rendered text so an assertion can see the count.
vi.mock("@/utils/i18n", () => ({
  i18n: {
    t: (key: string, substitutions: string[] = []) =>
      substitutions.length > 0 ? `${key}[${substitutions.join(",")}]` : key,
  },
}))

function storeNotice(notice: {
  resetSections: string[]
  droppedProviderRows: number
  backupKey: string | null
}) {
  memory.set(NOTICE_KEY, { recoveredAt: 0, ...notice })
}

beforeEach(() => {
  memory.clear()
})

afterEach(cleanup)

describe("ConfigRecoveryNotice", () => {
  it("says how many provider rows were dropped", async () => {
    storeNotice({ resetSections: [], droppedProviderRows: 3, backupKey: null })

    render(<ConfigRecoveryNotice />)

    expect(await screen.findByText("configRecovery.droppedProviderRows[3]")).toBeInTheDocument()
  })

  it("shows no dropped-row line when nothing was dropped", async () => {
    storeNotice({ resetSections: ["contextMenu"], droppedProviderRows: 0, backupKey: null })

    render(<ConfigRecoveryNotice />)

    // The notice itself is up; only the dropped-row line is absent.
    expect(await screen.findByText("configRecovery.resetSections[1]")).toBeInTheDocument()
    expect(screen.queryByText(/configRecovery\.droppedProviderRows/)).not.toBeInTheDocument()
  })
})
