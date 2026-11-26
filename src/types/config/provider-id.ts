import { z } from "zod"

/**
 * Reads `schema`'s provider id as config stores it.
 *
 * The id is plain: this build talks to no Read Frog server, so there are no
 * built-in provider ids to translate on the way in.
 */
export const storedProviderIdSchema = z.string().nonempty()

/** An optional id, which an empty string satisfies as before. */
export const optionalStoredProviderIdSchema = z.string().optional()

/** A list of provider ids. */
export const storedProviderIdListSchema = z.array(z.string().min(1))
