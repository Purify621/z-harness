/** Map MCP diagnostic text to a locale key the settings page can render. */

/**
 * Classify a connection or probe failure for user-facing copy.
 * @param detail - raw diagnostic text from the host or SDK.
 * @returns a locale key in the capabilities dictionary.
 */
export function mcpErrorKey(detail: string | undefined): string {
  const text = (detail ?? '').toLowerCase()
  if (text === '') return 'errorUnknown'
  if (/econnrefused|connection refused/.test(text)) return 'errorRefused'
  if (/etimedout|timed out|timeout|aborterror|the operation was aborted/.test(text)) return 'errorTimeout'
  if (/und_err_socket|other side closed|fetch failed|socketerror|econnreset/.test(text)) return 'errorClosed'
  if (/\b401\b|unauthorized|invalid.?token/.test(text)) return 'errorUnauthorized'
  if (/\b403\b|forbidden/.test(text)) return 'errorForbidden'
  if (/\b404\b|not found/.test(text)) return 'errorNotFound'
  if (/\b5\d\d\b|internal server/.test(text)) return 'errorServer'
  if (/version negotiation|protocol/.test(text)) return 'errorProtocol'
  if (/waiting-credentials|missing.*credential|cos_token/.test(text)) return 'errorCredentials'
  return 'errorUnknown'
}

/**
 * Remaining whole seconds until the next reconnect attempt.
 * @param nextRetryAtMs - epoch milliseconds of the scheduled attempt.
 * @param now - current epoch milliseconds.
 * @returns a non-negative second count.
 */
export function retryWaitSeconds(nextRetryAtMs: number | undefined, now: number): number {
  if (nextRetryAtMs === undefined) return 0
  return Math.max(0, Math.ceil((nextRetryAtMs - now) / 1000))
}
