import type { ErrorAction } from "@/utils/error-action"
import { StreamPortError } from "@/utils/content-script/port-streaming"
import { isExtensionContextInvalidatedError } from "@/utils/error/extension-context"
import { extractAISDKErrorMessage } from "@/utils/error/extract-message"
import { i18n } from "@/utils/i18n"

export interface SelectionToolbarInlineError {
  title: string
  description: string
  action?: ErrorAction
}

type SelectionToolbarPrecheckErrorCode =
  | "missingSelection"
  | "providerDisabled"
  | "providerUnavailable"

const UNEXPECTED_ERROR_MESSAGE = "Unexpected error occurred"

export function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError"
}

function getErrorTitle() {
  return i18n.t("translationHub.translationFailed")
}

function getErrorFallbackDescription() {
  return i18n.t("translationHub.translationFailedFallback")
}

function getPrecheckErrorDescription(code: SelectionToolbarPrecheckErrorCode) {
  return i18n.t(`options.selectionToolbar.errors.${code}` as never)
}

function toErrorDescription(error: unknown) {
  // Raw "Extension context invalidated." tells the user nothing actionable, and
  // the popover's retry button can never recover from it — only a reload can.
  if (isExtensionContextInvalidatedError(error)) {
    return i18n.t("translation.extensionContextInvalidated")
  }

  const message = extractAISDKErrorMessage(error)
  if (!message || message === UNEXPECTED_ERROR_MESSAGE) {
    return getErrorFallbackDescription()
  }

  return message
}

export function createSelectionToolbarPrecheckError(
  code: SelectionToolbarPrecheckErrorCode,
): SelectionToolbarInlineError {
  return {
    title: getErrorTitle(),
    description: getPrecheckErrorDescription(code),
  }
}

export function createSelectionToolbarRuntimeError(error: unknown): SelectionToolbarInlineError {
  return {
    title: getErrorTitle(),
    description: toErrorDescription(error),
    action: error instanceof StreamPortError ? error.action : undefined,
  }
}
