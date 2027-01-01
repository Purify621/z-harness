/** User-facing failure classes and reconnect countdowns retain their meaning. */
import { expect, it } from 'vitest'
import { CapabilitiesClientError } from '../src/client/errors.ts'
import { mcpErrorKey, retryWaitSeconds } from '../src/client/mcp-error.ts'

it.each([
  [undefined, 'errorUnknown'], ['unclassified failure', 'errorUnknown'],
  ['ECONNREFUSED', 'errorRefused'], ['operation timed out', 'errorTimeout'],
  ['SocketError: other side closed', 'errorClosed'], ['401', 'errorUnauthorized'],
  ['403', 'errorForbidden'], ['404', 'errorNotFound'], ['503', 'errorServer'],
  ['version negotiation', 'errorProtocol'], ['missing credential', 'errorCredentials'],
])('classifies %s', (detail, expected) => {
  expect(mcpErrorKey(detail)).toBe(expected)
})

it('rounds a scheduled retry up to the next whole second but never below zero', () => {
  expect(retryWaitSeconds(undefined, 1000)).toBe(0)
  expect(retryWaitSeconds(3001, 1000)).toBe(3)
  expect(retryWaitSeconds(999, 1000)).toBe(0)
})

it('preserves a stable client error code, message and cause', () => {
  const cause = new Error('offline')
  const error = new CapabilitiesClientError('Failed to read', 'CAPABILITIES_FILE_READ_FAILED', { cause })
  expect(error.message).toBe('Failed to read')
  expect(error.code).toBe('CAPABILITIES_FILE_READ_FAILED')
  expect(error.cause).toBe(cause)
  expect(new CapabilitiesClientError('HTTP error', 'CAPABILITIES_HTTP_FAILED').code).toBe('CAPABILITIES_HTTP_FAILED')
})
