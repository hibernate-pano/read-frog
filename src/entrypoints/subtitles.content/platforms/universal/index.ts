import type { PlatformConfig } from "@/entrypoints/subtitles.content/platforms"
import { TextTrackFetcher } from "@/utils/subtitles/fetchers"
import { UniversalVideoAdapter } from "../../universal-adapter"
import { TRACK_VIDEO_SELECTOR } from "./config"

/**
 * The fallback for a page that is no platform's: the video's own caption track is the source,
 * read through the same text-track fetcher X.com uses. The cues come from the browser, so a
 * track works whatever serves it, a file, a blob or a stream. A page whose video the site swaps
 * out later keeps this adapter; V1 re-targets on the next page load.
 */
export function createUniversalSubtitlesAdapter(config: PlatformConfig) {
  return new UniversalVideoAdapter({
    config,
    fetchers: {
      native: () =>
        new TextTrackFetcher({
          resolveVideo: () => document.querySelector<HTMLVideoElement>(TRACK_VIDEO_SELECTOR),
          getVideoId: () => null,
        }),
    },
  })
}
