export type SubtitlesState = "idle" | "loading" | "error"

export interface StateData {
  state: SubtitlesState
  message?: string
  /**
   * An error that stays until the next state instead of hiding after a few
   * seconds: translation is held, or the line on screen failed, and the reason
   * must not disappear while it is. The coordinator takes it down itself.
   */
  persistent?: boolean
  /**
   * Offers a retry beside the message. Only set when the same action can
   * actually succeed on a second try, such as a caption file that failed to load.
   */
  retry?: boolean
}

export interface SubtitlesFragment {
  text: string
  start: number
  end: number
  translation?: string
}
