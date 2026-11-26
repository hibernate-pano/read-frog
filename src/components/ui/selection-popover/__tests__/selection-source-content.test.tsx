// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { afterEach, describe, expect, it } from "vitest"
import { TooltipProvider } from "@/components/ui/base-ui/tooltip"
import { configAtom } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { SelectionSourceContent } from "../selection-source-content"

function renderSource(text: string | null) {
  const store = createStore()
  store.set(configAtom, DEFAULT_CONFIG)
  return render(
    <Provider store={store}>
      <TooltipProvider>
        <SelectionSourceContent text={text} emptyPlaceholder="—" />
      </TooltipProvider>
    </Provider>,
  )
}

// The copy tooltip is the button's only accessible name.
function actionButtons() {
  return screen
    .queryAllByRole("button")
    .filter((button) => button.querySelector(".tabler-icon-copy"))
}

describe("SelectionSourceContent", () => {
  afterEach(cleanup)

  it("shows copy for the source text without expanding it", () => {
    renderSource("Hello there")

    expect(actionButtons()).toHaveLength(1)
  })

  it("shows no copy when there is no source text", () => {
    renderSource(null)

    expect(screen.getByText("—")).toBeInTheDocument()
    expect(actionButtons()).toHaveLength(0)
  })
})
