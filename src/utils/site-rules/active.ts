import type { SiteRule } from "@/types/config/site-rules"
import { BUILT_IN_SITE_RULES } from "./built-in"

/**
 * The built-in rules in effect in this context.
 *
 * This build ships no remote rule document: the rules that used to be
 * published to `rules.readfrog.app` are gone with the rest of the official
 * services, so the bundled set is the whole set. Every extension context
 * (the background, each frame's content script, the options page) reads the
 * same bundled rules, so no synchronization is needed.
 */
let activeRules: SiteRule[] | null = null

/** The same array until the rules change, so it serves as a memo key and a store snapshot. */
export function getActiveBuiltInSiteRules(): SiteRule[] {
  activeRules ??= BUILT_IN_SITE_RULES
  return activeRules
}
