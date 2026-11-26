import type { APICallError } from "ai"
import { RetryButton } from "./retry-button"

/**
 * A failed node's in-place error: a retry, and the provider's own message on
 * hover. There is no report-an-issue button any more — this build talks to no
 * Read Frog server, so a failed request is between the reader and their own
 * provider, and its message says what to fix.
 */
export function TranslationError({ nodes, error }: { nodes: ChildNode[]; error: APICallError }) {
  return (
    <div className="notranslate inline-flex items-center justify-center gap-1 px-1.5">
      <RetryButton nodes={nodes} />
      <span className="max-w-[40ch] truncate text-caption text-destructive" title={error.message}>
        {error.message}
      </span>
    </div>
  )
}
