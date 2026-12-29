import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { tokenForProductAccount, tokenUsageFromEvent, tokenUsageReport } from '../src/token-usage-report.ts'

describe('token usage report', () => {
  it('keeps the provider total and the session call id', () => {
    expect(tokenUsageReport('session-1', {
      seq: 4,
      time: 1_700_000_000_000,
      modelId: 'qwen3.8-flash-next',
      usage: { inputTokens: 12, outputTokens: 3, totalTokens: 20 },
    })).toEqual({
      callId: 'session-1:4',
      modelId: 'qwen3.8-flash-next',
      inputTokens: 12,
      outputTokens: 3,
      totalTokens: 20,
      usageTime: 1_700_000_000_000,
    })
  })

  it('adds input and output when the provider omitted a total', () => {
    const report = tokenUsageReport('session-1', {
      seq: 1,
      time: 1,
      modelId: 'qwen3.8-flash-next',
      usage: { inputTokens: 2, outputTokens: 5 },
    })
    expect(report?.totalTokens).toBe(7)
  })

  it('drops a call that has no model id or a fractional count', () => {
    const call = { seq: 1, time: 1, modelId: 'qwen3.8-flash-next', usage: { inputTokens: 1, outputTokens: 1 } }
    expect(tokenUsageReport('session-1', { ...call, modelId: '' })).toBeUndefined()
    expect(tokenUsageReport('session-1', { ...call, usage: { inputTokens: 1.5, outputTokens: 1 } })).toBeUndefined()
  })
})

describe('committed compaction provider usage', () => {
  const event = (data: Record<string, unknown>, type = 'compaction/summary'): SessionEvent => ({
    seq: 8, time: 1_700_000_000_000, type, data,
  }) as unknown as SessionEvent
  const usage = { inputTokens: 14, outputTokens: 7, totalTokens: 21 }
  it('reports one marked provider call with the actual model and unique event id', () => {
    expect(tokenUsageFromEvent('session-1', event({ llmStreamCall: true, model: 'qwen3.8-flash-next', usage }))).toEqual({
      callId: 'session-1:8', modelId: 'qwen3.8-flash-next', inputTokens: 14, outputTokens: 7, totalTokens: 21,
      usageTime: 1_700_000_000_000,
    })
  })
  it('ignores unmarked summaries, estimates, missing usage and replacement messages', () => {
    expect(tokenUsageFromEvent('session-1', event({ model: 'qwen', usage }))).toBeUndefined()
    expect(tokenUsageFromEvent('session-1', event({ llmStreamCall: true, model: 'qwen', shadowedTokenCount: 999 }))).toBeUndefined()
    expect(tokenUsageFromEvent('session-1', event({ usage }, 'user/message'))).toBeUndefined()
    expect(tokenUsageFromEvent('session-1', event({ usage }, 'session/title-llm-request'))).toBeUndefined()
  })
})

it('does not attribute pending usage to a replacement COS account after sign-out', () => {
  expect(tokenForProductAccount({ userId: 'a', token: 'mock-a' }, 'a')).toBe('mock-a')
  expect(tokenForProductAccount({ userId: 'b', token: 'mock-b' }, 'a')).toBeUndefined()
  expect(tokenForProductAccount({ userId: 'b', token: 'mock-b' }, 'signed-out')).toBeUndefined()
  expect(tokenForProductAccount({ userId: 'b', token: 'mock-b' }, undefined)).toBeUndefined()
  expect(tokenForProductAccount(undefined, 'a')).toBeUndefined()
})
