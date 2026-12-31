/** Account library failures shared by the browser view and Host route. */
import { HarnessError } from '@deepseek-ai/dsh-error'

/** Stable conditions for reporting material errors without trusting response text. */
export type MaterialErrorCode =
  | 'MATERIAL_INVALID_CONFIGURATION' // Correct the account library location.
  | 'MATERIAL_SOURCE_UNAVAILABLE' // Read or inspect the reference again.
  | 'MATERIAL_INVALID_RESPONSE' // Reject an incomplete successful response.
  | 'MATERIAL_GRANT_UNAVAILABLE' // Select a file through native intake again.
  | 'MATERIAL_DRAFT_REJECTED' // Report failure to insert into the selected draft.
  | 'MATERIAL_TARGET_UNAVAILABLE' // Select a workspace or conversation.
  | 'MATERIAL_REQUEST_FAILED' // Report failed catalogue transport.
  | 'MATERIAL_RELINK_REQUIRES_NATIVE_FILE' // Select a local file rather than upload a copy.

/** Material-library operation failure; the UI retains its localized outcome. */
export class MaterialError extends HarnessError {
  override readonly code: MaterialErrorCode

  constructor(message: string, code: MaterialErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'MaterialError'
    this.code = code
  }
}
