import { createCn } from "cn/config"

/**
 * The class merger knows Tailwind's default `text-*` sizes by name, not our
 * `--text-*` tokens. Unregistered, `text-body` reads as a *colour*: it either
 * disappears when a colour follows it in the same call, or it takes the colour
 * down with it (`cn("text-primary-foreground", "text-body")` lost the white and
 * made button labels invisible). Register the five tokens as font sizes.
 */
export const cn = createCn({
  extend: {
    classGroups: {
      "font-size": [{ text: ["caption", "body", "heading", "title", "reader"] }],
    },
  },
})
