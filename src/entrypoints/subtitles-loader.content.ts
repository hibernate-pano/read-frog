import { defineContentScript } from "#imports"
import { runContentLoader } from "@/utils/content-runtime/loader"
import { shouldSkipDocument } from "@/utils/content-runtime/page-guards"
import { getTopPageUrl } from "@/utils/content-runtime/top-page-url"
import { getSubtitlesPlatformForHostname } from "@/utils/subtitles/platform-host"
import { subtitlesContentScriptMatches } from "./subtitles.content/content-script-matches"
import { findTrackVideo, watchForTrack } from "./subtitles.content/platforms/universal/detect"

/**
 * Video subtitles. Like the loader every page gets, this only decides whether
 * to import the shared content runtime, which then runs the subtitles part.
 * It goes into every frame of every page: a player can be embedded in
 * another site's page, and any page's own video may carry caption tracks.
 *
 * A named platform's host runs the part as before. Every other page runs it
 * only when a video really carries an HTML5 <track>: a page without one imports
 * nothing and starts nothing. What such a page pays is the 16.8 KB script every
 * frame gets, two DOM lookups when this runs (the Cloudflare-challenge guard and
 * the video search) and two passive document listeners (a track's load, a
 * video's playing) that go away with the context. A player can add its video and
 * track after this runs, so those events ask again; neither scans the page.
 */
export default defineContentScript({
  matches: subtitlesContentScriptMatches,
  allFrames: true,
  async main(ctx) {
    if (shouldSkipDocument(document)) return

    if (getSubtitlesPlatformForHostname(window.location.hostname) || findTrackVideo(document)) {
      await runContentLoader(["subtitles"], { getTopPageUrl })
      return
    }

    ctx.onInvalidated(
      watchForTrack(document, () => {
        void runContentLoader(["subtitles"], { getTopPageUrl })
      }),
    )
  },
})
