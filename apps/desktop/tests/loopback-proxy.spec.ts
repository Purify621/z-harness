import { expect, it } from 'vitest'
import { installLoopbackProxyBypass, withLoopbackProxyBypass } from '../src/loopback-proxy.ts'

it('adds loopback names to an empty bypass list', () => {
  expect(withLoopbackProxyBypass(undefined)).toBe('localhost,127.0.0.1,::1')
  expect(withLoopbackProxyBypass('')).toBe('localhost,127.0.0.1,::1')
})

it('keeps existing bypass entries and a full wildcard', () => {
  expect(withLoopbackProxyBypass('corp.example, localhost')).toBe('corp.example,localhost,127.0.0.1,::1')
  expect(withLoopbackProxyBypass('*')).toBe('*')
  expect(withLoopbackProxyBypass('127.0.0.1,::1,LOCALHOST')).toBe('127.0.0.1,::1,LOCALHOST')
})

it('writes the variable Node reads first', () => {
  const preferred = { no_proxy: 'corp.example', NO_PROXY: 'ignored.example' }
  installLoopbackProxyBypass(preferred)
  expect(preferred.no_proxy).toBe('corp.example,localhost,127.0.0.1,::1')
  expect(preferred.NO_PROXY).toBe('ignored.example')

  const upper = { NO_PROXY: '' }
  installLoopbackProxyBypass(upper)
  expect(upper.NO_PROXY).toBe('localhost,127.0.0.1,::1')

  const absent: NodeJS.ProcessEnv = {}
  installLoopbackProxyBypass(absent)
  expect(absent.NO_PROXY).toBe('localhost,127.0.0.1,::1')
  installLoopbackProxyBypass(absent)
  expect(absent.NO_PROXY).toBe('localhost,127.0.0.1,::1')
})
