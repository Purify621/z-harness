import { CosError } from './cos-error.ts'

/** The user closed the login window. Callers exit without a diagnostic report. */
export class CosLoginCancelled extends CosError {
  constructor() {
    super('COS login cancelled', 'COS_LOGIN_CANCELLED')
    this.name = 'CosLoginCancelled'
  }
}

/** IPC names for the COS login window. */

export const COS_LOGIN_IPC = {
  submit: 'zjh-cos-login-submit',
} as const

/** Result of one login attempt. A success carries no profile; the shell then shows the harness boot page. */
export type CosLoginResult = { readonly ok: true } | { readonly ok: false; readonly message: string }
