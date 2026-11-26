// @vitest-environment jsdom
import type { ReactElement } from "react"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { afterEach, describe, expect, it, vi } from "vitest"
import { TooltipProvider } from "@/components/ui/base-ui/tooltip"
import { configAtom } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { ShadowWrapperContext } from "@/utils/react-shadow-host/create-shadow-host"
import { RetryButton } from "../retry-button"

describe("translation error shadow portals", () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    document.body.innerHTML = ""
  })

  function renderInShadow(ui: ReactElement) {
    const store = createStore()
    store.set(configAtom, DEFAULT_CONFIG)

    const shadowWrapper = document.createElement("div")
    shadowWrapper.id = "shadow-wrapper"
    document.body.appendChild(shadowWrapper)

    const result = render(
      <Provider store={store}>
        <ShadowWrapperContext value={shadowWrapper}>
          <TooltipProvider>{ui}</TooltipProvider>
        </ShadowWrapperContext>
      </Provider>,
    )

    return { shadowWrapper, ...result }
  }

  it("mounts retry tooltip content inside the shadow wrapper", async () => {
    const { container, shadowWrapper } = renderInShadow(<RetryButton nodes={[]} />)
    const trigger = container.querySelector("[data-slot='tooltip-trigger']")

    expect(trigger).toBeTruthy()
    fireEvent.mouseEnter(trigger!)
    fireEvent.focus(trigger!)

    await waitFor(() => {
      expect(shadowWrapper.querySelector("[data-slot='tooltip-content']")).toBeTruthy()
    })

    const tooltip = shadowWrapper.querySelector("[data-slot='tooltip-content']")

    expect(tooltip).toHaveTextContent("Retry translation")
    expect(shadowWrapper.contains(tooltip)).toBe(true)
  })
})
