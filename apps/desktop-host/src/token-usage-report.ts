/** Reports one finished model call's token counts to the COS usage API. */

import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session'

/** Gateway prefix used by the AI module (`/api/ai/zy/apikeyinit`). StripPrefix leaves `/TokenUsage/report`. */
const REPORT_PATH = '/api/ai/TokenUsage/report'

/**
 * One usage record the desktop can send after a model call settles.
 */
export interface TokenUsageReport {
  readonly callId: string
  readonly modelId: string
  readonly inputTokens: number
  readonly outputTokens: number
  readonly totalTokens: number
  readonly usageTime: number
}

/**
 * Build the report for one assistant message, or undefined when it has no token accounting.
 * @param sessionId - session that owns the message.
 * @param call - sequence, time, model id, and the adapter's token counts.
 * @returns the usage body, or undefined when the call recorded no usage or no model id.
 */
export function tokenUsageReport(sessionId: string, call: {
  readonly seq: number
  readonly time: number
  readonly modelId: string
  readonly usage: { readonly inputTokens: number; readonly outputTokens: number; readonly totalTokens?: number }
}): TokenUsageReport | undefined {
  const { inputTokens, outputTokens, totalTokens } = call.usage
  if (call.modelId === '' || !whole(inputTokens) || !whole(outputTokens) || (totalTokens !== undefined && !whole(totalTokens))) return undefined
  return {
    callId: `${sessionId}:${String(call.seq)}`.slice(0, 64),
    modelId: call.modelId,
    inputTokens,
    outputTokens,
    totalTokens: totalTokens ?? inputTokens + outputTokens,
    usageTime: call.time,
  }
}

/**
 * Send settled assistant usage to COS. Missing login or a failed request leaves the conversation unaffected.
 * @param ctx - host context whose sessions emit assistant messages.
 */
export function installTokenUsageReporter(ctx: Context): void {
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'assistant/message' || event.data.usage === undefined) return
    const report = tokenUsageReport(session.id, {
      seq: event.seq,
      time: event.time,
      modelId: event.data.message.source.model,
      usage: event.data.usage,
    })
    if (report === undefined) return
    void sendUsage(report).catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error)
    })
  })
}

function whole(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0
}

async function sendUsage(report: TokenUsageReport): Promise<void> {
  const origin = await readCosOrigin()
  const token = await readToken()
  if (origin === undefined || token === undefined) return
  const response = await fetch(`${origin}${REPORT_PATH}`, {
    method: 'POST',
    headers: { Authorization: token, 'content-type': 'application/json' },
    body: JSON.stringify(report),
  })
  if (!response.ok) throw new Error(`token usage report failed: ${String(response.status)}`)
}

async function readCosOrigin(): Promise<string | undefined> {
  const override = process.env.DSH_COS_ORIGIN
  if (override !== undefined && override !== '') return override.replace(/\/$/, '')
  const resourcesPath = Reflect.get(process, 'resourcesPath')
  const packaged = typeof resourcesPath === 'string' && resourcesPath !== ''
    ? join(resourcesPath, 'brand', 'services.json')
    : undefined
  const checkout = fileURLToPath(new URL('../../../brand/services.json', import.meta.url))
  for (const path of [packaged, checkout]) {
    if (path === undefined) continue
    const origin = await readOriginFile(path)
    if (origin !== undefined) return origin
  }
  return undefined
}

async function readOriginFile(path: string): Promise<string | undefined> {
  let parsed: unknown
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'))
  } catch {
    // The packaged services file is absent when the host runs from a checkout.
    return undefined
  }
  return originFrom(parsed)
}

function originFrom(value: unknown): string | undefined {
  if (typeof value === 'object' && value !== null && 'cosOrigin' in value && typeof value.cosOrigin === 'string' && value.cosOrigin !== '') {
    return value.cosOrigin.replace(/\/$/, '')
  }
  return undefined
}

async function readToken(): Promise<string | undefined> {
  const home = process.env.DSH_HOME || join(homedir(), '.zharness')
  let parsed: unknown
  try {
    parsed = JSON.parse(await readFile(join(home, 'cos-user.json'), 'utf8'))
  } catch {
    // Signed-out and dev sessions have no COS token to report with.
    return undefined
  }
  return tokenFrom(parsed)
}

function tokenFrom(value: unknown): string | undefined {
  if (typeof value === 'object' && value !== null && 'token' in value && typeof value.token === 'string' && value.token !== '') {
    return value.token
  }
  return undefined
}
