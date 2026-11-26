/**
 * A call to action carried alongside an error — "Open settings", "Retry".
 * Described as data rather than a callback so the layer that raises the error
 * stays free of UI concerns, the action survives the trip across a message
 * port, and tests can assert on it without comparing functions. Whatever shows
 * the error (a toast, an inline alert) turns it into a button.
 *
 * This build talks to no Read Frog server and has no account, so no error is a
 * paywall or a log-in wall any more: an action now points at a local page, such
 * as the provider settings the reader has to fix.
 */
export interface ErrorAction {
  /** Already localized. */
  label: string
  /** Absolute URL, opened through the background worker on click. */
  url: string
}
