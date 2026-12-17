import { describe, expect, it } from 'vitest'
import { tokenUsageReport } from '../src/token-usage-report.ts'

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
