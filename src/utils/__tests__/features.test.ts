import type { Config } from "@/types/config/config"
import { describe, expect, it } from "vitest"
import { mergeWithArrayOverwrite } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import {
  childrenOf,
  FEATURE_IDS,
  isFeatureOn,
  isFeatureSwitchOn,
  isShown,
  parentOf,
  setFeatureOn,
  switchedOffFeature,
  TOP_LEVEL_FEATURES,
} from "../features"

function withFeatures(...patches: Partial<Config>[]): Config {
  return patches.reduce<Config>(
    (config, patch) => mergeWithArrayOverwrite(config, patch),
    DEFAULT_CONFIG,
  )
}

describe("feature tree", () => {
  it("reads parents and children off the dotted ids", () => {
    expect(parentOf("selectionToolbar.translate")).toBe("selectionToolbar")
    expect(parentOf("selectionToolbar")).toBeUndefined()
    expect(childrenOf("selectionToolbar")).toEqual(["selectionToolbar.translate"])
    expect(childrenOf("pageTranslation")).toEqual(["pageTranslation.hover"])
    expect(childrenOf("glossary")).toEqual([])
  })

  it("lists the top level in sidebar order", () => {
    expect(TOP_LEVEL_FEATURES).toEqual([
      "pageTranslation",
      "videoSubtitles",
      "inputTranslation",
      "floatingButton",
      "selectionToolbar",
      "contextMenu",
      "translationHub",
      "glossary",
    ])
  })

  it("has a parent for every dotted id", () => {
    const parents = FEATURE_IDS.flatMap((id) => parentOf(id) ?? [])
    expect(parents.filter((parent) => !FEATURE_IDS.includes(parent))).toEqual([])
  })
})

describe("isFeatureOn", () => {
  it("is on only while its own switch and every one above it are on", () => {
    const config = withFeatures(setFeatureOn("selectionToolbar", false))

    expect(isFeatureSwitchOn(config, "selectionToolbar.translate")).toBe(true)
    expect(isFeatureOn(config, "selectionToolbar.translate")).toBe(false)
    expect(isFeatureOn(config, "contextMenu")).toBe(true)

    const translateOff = withFeatures(setFeatureOn("selectionToolbar.translate", false))
    expect(isFeatureOn(translateOff, "selectionToolbar")).toBe(true)
    expect(isFeatureOn(translateOff, "selectionToolbar.translate")).toBe(false)
  })

  it("counts a switch the config has not got yet as on", () => {
    const premigration = { ...DEFAULT_CONFIG, translationHub: {} } as unknown as Config

    expect(isFeatureOn(premigration, "translationHub")).toBe(true)
  })
})

describe("setFeatureOn", () => {
  it("patches only the feature's own switch", () => {
    expect(setFeatureOn("selectionToolbar.translate", false)).toEqual({
      selectionToolbar: { features: { translate: { enabled: false } } },
    })
    expect(setFeatureOn("contextMenu", true)).toEqual({ contextMenu: { enabled: true } })

    const config = withFeatures(
      setFeatureOn("selectionToolbar.translate", false),
      setFeatureOn("selectionToolbar", false),
      setFeatureOn("selectionToolbar", true),
    )
    expect(isFeatureOn(config, "selectionToolbar.translate")).toBe(false)
    expect(isFeatureOn(config, "contextMenu")).toBe(true)
  })
})

describe("isShown", () => {
  it("shows an untagged surface, and a tagged one while all its features are on", () => {
    const config = withFeatures(setFeatureOn("glossary", false))

    expect(isShown(config, undefined)).toBe(true)
    expect(isShown(config, "contextMenu")).toBe(true)
    expect(isShown(config, ["contextMenu", "glossary"])).toBe(false)
    expect(isShown(config, [])).toBe(true)
  })
})

describe("switchedOffFeature", () => {
  it("names the highest switch that is off, through the tag's features in order", () => {
    const config = withFeatures(
      setFeatureOn("selectionToolbar", false),
      setFeatureOn("selectionToolbar.translate", false),
      setFeatureOn("glossary", false),
    )

    expect(switchedOffFeature(config, "selectionToolbar.translate")).toBe("selectionToolbar")
    expect(switchedOffFeature(config, ["contextMenu", "glossary"])).toBe("glossary")
    expect(switchedOffFeature(config, "contextMenu")).toBeUndefined()
    expect(switchedOffFeature(config, undefined)).toBeUndefined()

    const onlyTranslateOff = withFeatures(setFeatureOn("selectionToolbar.translate", false))
    expect(switchedOffFeature(onlyTranslateOff, "selectionToolbar.translate")).toBe(
      "selectionToolbar.translate",
    )
  })
})
