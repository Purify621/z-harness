/** Expected browser-side capabilities failures. */
import { HarnessError } from '@deepseek-ai/dsh-error'

/** Stable client failure classes. */
export type CapabilitiesClientErrorCode = 'CAPABILITIES_HTTP_FAILED' | 'CAPABILITIES_FILE_READ_FAILED'
  | 'CAPABILITIES_IMPORT_PICK_ZIP' | 'CAPABILITIES_IMPORT_ZIP_TOO_LARGE'

/** Carries the client failure class while preserving the message displayed by the manager. */
export class CapabilitiesClientError extends HarnessError {
  override readonly code: CapabilitiesClientErrorCode

  constructor(message: string, code: CapabilitiesClientErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.code = code
  }
}
