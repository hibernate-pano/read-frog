import { z } from "zod"
import { storedProviderIdSchema } from "./provider-id"
import { shortcutSchema } from "./shortcut"

// Which side of the selection the toolbar opens on. "followDirection" is the
// side the drag ended on: below for a drag downward or along one line, above
// for one upward. "above" and "below" pin it to that side of the selection,
// and move it to the other side only when the chosen one has no room.
export const selectionToolbarPlacements = ["followDirection", "above", "below"] as const
export type SelectionToolbarPlacement = (typeof selectionToolbarPlacements)[number]
export const selectionToolbarPlacementSchema = z.enum(selectionToolbarPlacements)

export const selectionToolbarFeatureSchema = z.object({
  enabled: z.boolean(),
  providerId: storedProviderIdSchema,
  shortcut: shortcutSchema,
})

export type SelectionToolbarFeature = z.infer<typeof selectionToolbarFeatureSchema>
