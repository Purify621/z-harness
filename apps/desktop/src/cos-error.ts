/** Failures owned by the native COS account, page and update integrations. */
import { HarnessError } from '@deepseek-ai/dsh-error'

/** Stable failure classes for report, correction or retry in the native shell. */
export type CosErrorCode =
  | 'COS_CONFIGURATION_INVALID' // Correct the bundled service configuration.
  | 'COS_TOKEN_INVALID' // Obtain a valid token rather than retry with the same one.
  | 'COS_USER_ID_INVALID' // Reject malformed account identity.
  | 'COS_LOGIN_REJECTED' // Correct account credentials or expired session.
  | 'COS_LOGIN_FAILED' // Report unsuccessful login transport.
  | 'COS_LOGIN_INVALID_RESPONSE' // Do not trust the malformed login response.
  | 'COS_PROFILE_UNAVAILABLE' // Account metadata was absent.
  | 'COS_LOGIN_CANCELLED' // User cancelled the native login window.
  | 'COS_LOGIN_WINDOW_FAILED' // Native login window could not be opened.
  | 'COS_SESSION_UNAVAILABLE' // Sign in before opening page or checking updates.
  | 'COS_UPDATE_INVALID_RESPONSE' // Do not use malformed release metadata.
  | 'COS_UPDATE_REQUEST_FAILED' // Report failed release or file-ticket request.
  | 'COS_UPDATE_DOWNLOAD_FAILED' // Report failed installer transfer.
  | 'COS_UPDATE_INTEGRITY_MISMATCH' // Reject an installer that fails its checksum.

/** Native COS failure; display messages keep the existing product copy. */
export class CosError extends HarnessError {
  override readonly code: CosErrorCode

  constructor(message: string, code: CosErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'CosError'
    this.code = code
  }
}
