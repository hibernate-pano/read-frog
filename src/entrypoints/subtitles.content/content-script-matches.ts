/**
 * Where the subtitles loader goes in. The last two patterns are the generic fallback: a page
 * that is no named platform's still gets the loader, which runs the subtitles part only for a
 * document that really has an HTML5 <track> (see subtitles-loader.content.ts). The named hosts
 * stay listed for their own platform code, which runs whatever the page holds.
 */
export const subtitlesContentScriptMatches = [
  "*://*.youtube.com/*",
  "*://*.youtube-nocookie.com/*",
  "*://x.com/*",
  "*://*.x.com/*",
  "*://twitter.com/*",
  "*://*.twitter.com/*",
  "*://www.netflix.com/*",
  "*://www.bilibili.com/*",
  "*://*.udemy.com/*",
  "*://courses.edx.org/*",
  // Every other page, for a video with HTML5 <track> caption tracks.
  "*://*/*",
  "file:///*",
]
