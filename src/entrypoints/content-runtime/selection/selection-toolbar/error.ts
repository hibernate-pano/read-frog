import type { ErrorAction } from "@/utils/error-action"
import { browser } from "#imports"
import { StreamPortError } from "@/utils/content-script/port-streaming"
import { isExtensionContextInvalidatedError } from "@/utils/error/extension-context"
import { extractAISDKErrorMessage } from "@/utils/error/extract-message"
import { i18n } from "@/utils/i18n"
import { buildProviderConfigRoute } from "@/utils/navigation"

/** What the selection popup's error state shows. */
export interface SelectionPopupError {
  title: string
  description: string
  /** "Open settings", for errors the reader fixes in the provider config. */
  action?: ErrorAction
}

/** Why the selection popup cannot translate right now, before any request. */
export type SelectionPopupProviderError =
  | "providerUnavailable"
  | "providerDisabled"
  | "noProvider"
  | "keyMissing"

const UNEXPECTED_ERROR_MESSAGE = "Unexpected error occurred"

// A provider that rejects the key — 401/403 from the endpoint, or the SDK's
// own wording — is fixed in the provider settings, so those errors get the
// button. Everything else (network, rate limit, model) is retried here.
const AUTH_ERROR_PATTERN =
  /\b(401|403)\b|unauthorized|forbidden|invalid api key|incorrect api key|authentication|api key/i

// A stream the background refused is an extension bug, not advice the reader
// can act on: "A text stream requires a provider config" once reached users as
// if checking their key would help. The request payload now carries the config
// by type, so this is a safety net that keeps internal wording out of the card.
const INTERNAL_STREAM_ERROR_PATTERN = /requires a provider config/i

export function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError"
}

export function getSelectionPopupProviderErrorDetail(error: SelectionPopupProviderError) {
  if (error === "providerUnavailable") {
    return {
      title: i18n.t("selectionPopup.providerUnavailable.title"),
      description: i18n.t("selectionPopup.providerUnavailable.description"),
    }
  }
  if (error === "providerDisabled") {
    return {
      title: i18n.t("selectionPopup.providerDisabled.title"),
      description: i18n.t("selectionPopup.providerDisabled.description"),
    }
  }
  if (error === "noProvider") {
    return {
      title: i18n.t("selectionPopup.providerUnavailable.title"),
      description: i18n.t("popupSetup.noProvider"),
    }
  }
  return {
    title: i18n.t("selectionPopup.providerUnavailable.title"),
    description: i18n.t("popupSetup.keyMissing"),
  }
}

// The provider is passed in because only the caller knows which one ran: the
// route it names is the row the reader fixes, not the top of the list.
export function getOpenProviderSettingsAction(providerId?: string | null): ErrorAction {
  const route = providerId
    ? buildProviderConfigRoute(providerId, { highlightApiKey: true })
    : "/api-providers"
  return {
    label: i18n.t("selectionPopup.openSettings"),
    url: browser.runtime.getURL(`/options.html#${route}`),
  }
}

function toErrorDescription(error: unknown) {
  // Raw "Extension context invalidated." tells the user nothing actionable, and
  // the retry button can never recover from it — only a reload can.
  if (isExtensionContextInvalidatedError(error)) {
    return i18n.t("translation.extensionContextInvalidated")
  }

  const message = extractAISDKErrorMessage(error)
  if (
    !message ||
    message === UNEXPECTED_ERROR_MESSAGE ||
    INTERNAL_STREAM_ERROR_PATTERN.test(message)
  ) {
    return i18n.t("selectionPopup.errorFallback")
  }

  return message
}

function toErrorAction(error: unknown, providerId?: string | null): ErrorAction | undefined {
  if (error instanceof StreamPortError && error.action) {
    return error.action
  }

  const description = toErrorDescription(error)
  return AUTH_ERROR_PATTERN.test(description)
    ? getOpenProviderSettingsAction(providerId)
    : undefined
}

export function createSelectionPopupError(
  error: unknown,
  providerId?: string | null,
): SelectionPopupError {
  return {
    title: i18n.t("selectionPopup.translationFailed"),
    description: toErrorDescription(error),
    action: toErrorAction(error, providerId),
  }
}
