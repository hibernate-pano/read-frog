import { describe, expect, it } from "vitest"
import { videoSubtitlesSchema } from "@/types/config/subtitles"
import { DEFAULT_CONFIG } from "@/utils/constants/config"

describe("videoSubtitlesSchema with a config stored before the generic platform", () => {
  it("fills the generic mode with the schema default", () => {
    const { generic: _generic, ...storedPlatforms } = DEFAULT_CONFIG.videoSubtitles.platforms
    const parsed = videoSubtitlesSchema.parse({
      ...DEFAULT_CONFIG.videoSubtitles,
      platforms: storedPlatforms,
    })

    expect(parsed.platforms.generic).toBe("manual")
  })
})
