import { describe, expect, it } from 'vitest'
import { SessionSeq, type SessionEvent } from '@deepseek-ai/dsh-session'
import { CompactionId } from '@deepseek-ai/dsh-compaction'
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
  const envelope = { seq: SessionSeq(8), time: 1_700_000_000_000 }
  const summary = {
    compactionId: CompactionId('test'), summary: [], rawOutput: [],
    shadowedRange: { start: SessionSeq(1), end: SessionSeq(4) }, shadowedSeqs: [SessionSeq(1), SessionSeq(4)],
    shadowedTokenCount: 100, provider: 'mock', model: 'qwen',
  }
  const event = (data: SessionEvent<'compaction/summary'>['data']): SessionEvent => ({
    ...envelope, type: 'compaction/summary', data,
  })
  const usage = { inputTokens: 14, outputTokens: 7, totalTokens: 21 }
  it('reports one marked provider call with the actual model and unique event id', () => {
    expect(tokenUsageFromEvent('session-1', event({ ...summary, llmStreamCall: true, model: 'qwen3.8-flash-next', usage }))).toEqual({
      callId: 'session-1:8', modelId: 'qwen3.8-flash-next', inputTokens: 14, outputTokens: 7, totalTokens: 21,
      usageTime: 1_700_000_000_000,
    })
  })
  it('ignores unmarked summaries, estimates, missing usage and replacement messages', () => {
    expect(tokenUsageFromEvent('session-1', event({ ...summary, usage }))).toBeUndefined()
    expect(tokenUsageFromEvent('session-1', event({ ...summary, llmStreamCall: true, shadowedTokenCount: 999 }))).toBeUndefined()
    const userData = {
      role: 'user' as const, id: 'mock' as SessionEvent<'user/message'>['data']['id'],
      content: [], source: { kind: 'user' as const }, usage,
    }
    const userEvent: SessionEvent<'user/message'> = { ...envelope, type: 'user/message', surfaceOp: 'append', data: userData }
    expect(tokenUsageFromEvent('session-1', userEvent)).toBeUndefined()
    const titleData = {
      titleProvider: 'mock' as SessionEvent<'session/title-llm-request'>['data']['titleProvider'],
      messageSeqs: [SessionSeq(1)], route: { provider: 'mock', model: 'qwen' }, system: '', messages: [], maxTokens: 32, usage,
    }
    const titleEvent: SessionEvent<'session/title-llm-request'> = { ...envelope, type: 'session/title-llm-request', data: titleData }
    expect(tokenUsageFromEvent('session-1', titleEvent)).toBeUndefined()
  })
})

it('does not attribute pending usage to a replacement COS account after sign-out', () => {
  expect(tokenForProductAccount({ userId: 'a', token: 'mock-a' }, 'a')).toBe('mock-a')
  expect(tokenForProductAccount({ userId: 'b', token: 'mock-b' }, 'a')).toBeUndefined()
  expect(tokenForProductAccount({ userId: 'b', token: 'mock-b' }, 'signed-out')).toBeUndefined()
  expect(tokenForProductAccount({ userId: 'b', token: 'mock-b' }, undefined)).toBeUndefined()
  expect(tokenForProductAccount(undefined, 'a')).toBeUndefined()
})
