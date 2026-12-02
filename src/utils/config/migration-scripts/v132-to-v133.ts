/**
 * Migration script from v132 to v133
 * - `floatingButton.clickAction` moves from the retired `"panel"` action to
 *   `"translate"`. This build has no side panel, so a button left on `"panel"`
 *   did nothing when clicked; translating the page is the action the same
 *   button has in a fresh install.
 *
 * Idempotent: a config already saying `"translate"` is returned by identity.
 */

export function migrate(oldConfig: any): any {
  return {
    ...oldConfig,
    floatingButton: {
      ...oldConfig.floatingButton,
      clickAction: "translate",
    },
  }
}
