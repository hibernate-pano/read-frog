import type { PlatformConfig } from "@/entrypoints/subtitles.content/platforms"

export const TRACK_VIDEO_ATTRIBUTE = "data-read-frog-track-video"
export const TRACK_PLAYER_ATTRIBUTE = "data-read-frog-track-player"

export const TRACK_VIDEO_SELECTOR = `video[${TRACK_VIDEO_ATTRIBUTE}="true"]`
export const TRACK_PLAYER_SELECTOR = `[${TRACK_PLAYER_ATTRIBUTE}="true"]`

/**
 * Marks the video and the box the subtitles mount in. The shared adapter finds its player by
 * selector, and a page it has never seen has no selector of its own to give; these namespaced
 * attributes serve for this document only.
 */
export function stampTrackPlayer(video: HTMLVideoElement): HTMLElement {
  const parent = video.parentElement
  const container =
    parent && parent !== document.body && parent !== document.documentElement
      ? parent
      : wrapAloneVideo(video)

  video.setAttribute(TRACK_VIDEO_ATTRIBUTE, "true")
  container.setAttribute(TRACK_PLAYER_ATTRIBUTE, "true")
  return container
}

/**
 * A video that is a direct child of <body> has no player box of its own, and a replaced element
 * renders no children, so the overlay cannot live inside it. A plain wrapper gives it a box
 * without styling anything.
 */
function wrapAloneVideo(video: HTMLVideoElement): HTMLElement {
  const wrapper = document.createElement("div")
  video.before(wrapper)
  wrapper.append(video)
  return wrapper
}

/**
 * The fallback page has no controls row to mount a button in and no site styles to match, so
 * the config carries only what the shared adapter reads: the player, and nothing platform
 * specific. Controls, ads, navigation and sidebar stay off.
 */
export function getUniversalConfig(): PlatformConfig {
  return {
    platform: "generic",
    selectors: {
      video: TRACK_VIDEO_SELECTOR,
      playerContainer: TRACK_PLAYER_SELECTOR,
    },
    events: {},
  }
}
