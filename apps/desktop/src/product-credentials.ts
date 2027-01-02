/** Desktop credential edits share the Host file lock and validate each replacement before committing it. */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { CREDENTIALS_FILENAME, parseCredentialsDocument, renderFlatLayoutMigration } from '@deepseek-ai/dsh-credentials-local'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { isScalar, parseDocument, type Document } from 'yaml'

type Edit = { ref: 'QWEN_API_KEY'; value: string } | { ref: 'COS_TOKEN'; value: string | undefined }

function invalid(detail: string): HarnessError {
  return new HarnessError(`Desktop: ${CREDENTIALS_FILENAME} (${detail}). Check the credential file before restarting.`, 'DESKTOP_INVALID_CREDENTIALS')
}

// The old writer replaced only the first line of a folded double-quoted token.
// Reproduce the serializer's exact continuation before accepting any deletion.
function repairLegacyToken(text: string): string | undefined {
  const lines = text.split(/\r?\n/u)
  const index = lines.findIndex(line => line.startsWith('  COS_TOKEN: "'))
  const header = lines[index]
  if (!header?.endsWith('"')) return
  const sample = parseDocument(`refs:\n${header}\n`)
  if (sample.errors.length) return
  const token = sample.getIn(['refs', 'COS_TOKEN'])
  if (typeof token !== 'string' || header !== `  COS_TOKEN: ${JSON.stringify(token)}`) return
  const continuation = sample.toString().split('\n').slice(2, -1)
  if (!continuation.length || !continuation.every((line, offset) => line === lines[index + 1 + offset])) return
  lines.splice(index + 1, continuation.length)
  const candidate = lines.join('\n')
  const doc = parseDocument(candidate)
  const node = doc.getIn(['refs', 'COS_TOKEN'], true)
  // The apparent header must actually be the value node under the root refs map.
  const offset = lines.slice(0, index).reduce((offset, line) => offset + line.length + 1, 0) + '  COS_TOKEN: '.length
  if (!doc.errors.length && isScalar(node) && node.value === token && node.range?.[0] === offset) return candidate
}

/** Recognize exact fold output for a token tail, including a single final
 * line for shorter tokens. Never use the reconstructed text as a credential.
 */
function canonicalLegacyTail(tail: string[]): boolean {
  const token = 'Bearer ' + tail.map(line => line.slice(4, -1)).join('')
  const canonical = parseDocument('refs:\n  COS_TOKEN: ' + JSON.stringify(token) + '\n').toString().split('\n').slice(2, -1)
  return isDeepStrictEqual(tail, canonical)
}

/** Recognize the old line-writer's orphaned token lines even after a token rotation.
 * This is deliberately limited to the exact quoted root COS_TOKEN node and
 * token-alphabet continuation lines; never guess about unknown YAML damage.
 * The caller is retiring this COS credential rather than recovering its value.
 */
function repairRetiredLegacyToken(text: string): string | undefined {
  const lines = text.split(/\r?\n/u)
  const index = lines.findIndex(line => line.startsWith('  COS_TOKEN: "'))
  const header = lines[index]
  if (!header?.endsWith('"')) return
  const sample = parseDocument('refs:\n' + header + '\n', { prettyErrors: false })
  const token = sample.getIn(['refs', 'COS_TOKEN'])
  if (sample.errors.length || typeof token !== 'string' || header !== '  COS_TOKEN: ' + JSON.stringify(token)) return
  let end = index + 1
  const continuation = /^ {4}[A-Za-z0-9._~+/=-]+\\$/u
  const final = /^ {4}[A-Za-z0-9._~+/=-]+"$/u
  while (continuation.test(lines[end] ?? '')) end++
  if (!final.test(lines[end] ?? '') || !canonicalLegacyTail(lines.slice(index + 1, end + 1))) return
  lines.splice(index + 1, end - index)
  const candidate = lines.join('\n')
  const doc = parseDocument(candidate, { prettyErrors: false })
  const node = doc.getIn(['refs', 'COS_TOKEN'], true)
  const offset = lines.slice(0, index).reduce((offset, line) => offset + line.length + 1, 0) + '  COS_TOKEN: '.length
  if (!doc.errors.length && isScalar(node) && node.value === token && node.range?.[0] === offset) return candidate
}

type DetachedCosTail = { kind: 'none' } | { kind: 'ambiguous' } | { kind: 'repair'; text: string }

/** Old sign-out deleted the COS header but not the serializer's continuation.
 * A detached continuation can be admitted as part of a preceding plain Qwen
 * scalar, so inspect this legacy shape even when YAML parsing succeeds.
 * Only recover a canonical token tail directly under root refs, or following
 * a complete quoted scalar or ordinary sk- Qwen key. Other placements require intervention.
 */
function inspectSignedOutLegacyCos(text: string): DetachedCosTail {
  const lines = text.split(/\r?\n/u)
  const refs = lines.indexOf('refs:')
  if (refs < 0 || lines.lastIndexOf('refs:') !== refs) return { kind: 'none' }
  let refsEnd = refs + 1
  while (refsEnd < lines.length && !/^[^ #\t]/u.test(lines[refsEnd] ?? '')) refsEnd++
  if (lines.slice(refs + 1, refsEnd).some(line => /^  COS_TOKEN:/u.test(line))) return { kind: 'none' }
  const full = /^ {4}[A-Za-z0-9._~+/=-]+\\$/u
  const final = /^ {4}[A-Za-z0-9._~+/=-]+"$/u
  let unverified = false
  const matches: Array<{ start: number; end: number; preceding: string; key?: string; value?: string }> = []
  for (let start = refs + 1; start < refsEnd; start++) {
    const preceding = lines[start - 1] ?? ''
    if (!full.test(lines[start] ?? '') && !final.test(lines[start] ?? '')) continue
    const ref = /^  ([A-Za-z_][A-Za-z0-9_]*):[ \t]+(.+)$/u.exec(preceding)
    let value: string | undefined
    if (preceding !== 'refs:') {
      if (!ref?.[1] || /\\$/u.test(preceding) || /^[>|]/u.test(ref[2] ?? '')) continue
      const standalone = parseDocument('refs:\n' + preceding + '\n', { prettyErrors: false })
      const scalar = standalone.getIn(['refs', ref[1]])
      if (standalone.errors.length || typeof scalar !== 'string') continue
      value = scalar
    }
    let end = start
    while (full.test(lines[end] ?? '')) end++
    if (end >= refsEnd || !final.test(lines[end] ?? '')) continue
    const tail = lines.slice(start, end + 1)
    if (!canonicalLegacyTail(tail)) {
      unverified = true
      start = end
      continue
    }
    matches.push({ start, end, preceding, ...(ref?.[1] === undefined ? {} : { key: ref[1] }), ...(value === undefined ? {} : { value }) })
    start = end
  }
  if (unverified) return { kind: 'ambiguous' }
  if (matches.length === 0) return { kind: 'none' }
  if (matches.length !== 1) return { kind: 'ambiguous' }
  const match = matches[0]
  if (match === undefined) return { kind: 'none' }
  const knownQwen = match.key === 'QWEN_API_KEY' && /^sk-[A-Za-z0-9._~+/=-]+$/u.test(match.value ?? '')
  const completeQuote = match.key !== undefined && match.value !== undefined
    && match.preceding === '  ' + match.key + ': ' + JSON.stringify(match.value)
  if (match.preceding !== 'refs:' && !knownQwen && !completeQuote) {
    return { kind: 'ambiguous' }
  }
  const candidate = [...lines.slice(0, match.start), ...lines.slice(match.end + 1)].join('\n')
  try {
    const cleaned = parseCredentialsDocument(candidate, CREDENTIALS_FILENAME)
    if (cleaned.refs.has('COS_TOKEN') || (match.key !== undefined && cleaned.refs.get(match.key) !== match.value)) {
      return { kind: 'ambiguous' }
    }
    // When the damaged YAML is accepted, prove exactly one known ref changed.
    // Otherwise the existing syntax/schema failure plus the strict canonical tail
    // and valid remaining document provide the narrow recovery evidence.
    let damaged: ReturnType<typeof parseCredentialsDocument> | undefined
    try { damaged = parseCredentialsDocument(text, CREDENTIALS_FILENAME) } catch { /* Expected for headless orphan. */ }
    if (damaged !== undefined) {
      if (match.key !== 'QWEN_API_KEY' || match.value === undefined || damaged.refs.get(match.key) === match.value) return { kind: 'ambiguous' }
      const expected = new Map(damaged.refs)
      expected.set(match.key, match.value)
      const options = { intAsBigInt: true, prettyErrors: false }
      if (!isDeepStrictEqual(expected, cleaned.refs) || !isDeepStrictEqual(damaged.records, cleaned.records)
        || !isDeepStrictEqual(foreignFields(parseDocument(text, options)), foreignFields(parseDocument(candidate, options)))) {
        return { kind: 'ambiguous' }
      }
    }
    return { kind: 'repair', text: candidate }
  } catch { return { kind: 'ambiguous' } }
}

function validate(text: string) {
  try {
    return parseCredentialsDocument(text, CREDENTIALS_FILENAME)
  } catch {
    // Parser messages can include untrusted field names or scalar values.
    throw invalid('invalid credential document')
  }
}

/** Read exact bytes, including the absence of a file; do not treat other I/O errors as empty. */
async function readCredentialBytes(path: string): Promise<Buffer | undefined> {
  try {
    return await readFile(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return undefined
  }
}

/** Compare unknown root fields in the same lossless YAML integer mode as the Host writer. */
function foreignFields(document: Document): Record<string, unknown> {
  const root: unknown = document.toJS()
  if (typeof root !== 'object' || root === null) return {}
  return Object.fromEntries(Object.entries(root).filter(([key]) =>
    key !== 'version' && key !== 'refs' && key !== 'records'))
}

/**
 * Migrate flat references before seeding Qwen or synchronizing COS. A recognized token repair
 * requires a private backup. Other invalid documents stop startup without replacement.
 * @param home - Product home shared with the Host.
 * @param edit - Reference and value, or undefined to remove the COS token.
 * @param retireLegacyCos - Allow strict retirement of a known legacy token fragment.
 * @returns whether the edited reference existed before the edit.
 */
export async function editProductCredential(home: string, edit: Edit, retireLegacyCos = false): Promise<boolean> {
  await mkdir(home, { recursive: true, mode: 0o700 })
  const path = join(home, CREDENTIALS_FILENAME)
  return withFileLock(path, async () => {
    const originalBytes = await readCredentialBytes(path)
    const original = originalBytes?.toString('utf8') ?? ''
    if (originalBytes !== undefined) {
      if (!Buffer.from(original, 'utf8').equals(originalBytes)) throw invalid('invalid UTF-8')
      if (process.platform !== 'win32' && ((await stat(path)).mode & 0o077) !== 0) {
        throw invalid('file must only be readable by its owner')
      }
    }
    const migrated = renderFlatLayoutMigration(original)
    const source = migrated ?? (original || 'version: 1\n')
    const options = { intAsBigInt: true, prettyErrors: false }
    const detached = retireLegacyCos ? inspectSignedOutLegacyCos(source) : { kind: 'none' as const }
    if (detached.kind === 'ambiguous') throw invalid('unverified legacy token fragment; original file preserved')
    const retiredDetached = detached.kind === 'repair'
    let text = detached.kind === 'repair' ? detached.text : source
    let document = parseDocument(text, options)
    const problem = document.errors[0]
    if (problem) {
      const repaired = repairLegacyToken(source) ?? (retireLegacyCos ? repairRetiredLegacyToken(source) : undefined)
      if (!repaired) {
        const line = source.slice(0, problem.pos[0]).split('\n').length
        throw invalid(`${problem.code}, line ${line}`)
      }
      text = repaired
      document = parseDocument(text, options)
    }
    const before = validate(text)
    const current = before.refs.get(edit.ref)
    if (edit.ref === 'QWEN_API_KEY' ? current === undefined : current !== edit.value) {
      const beforeForeign = foreignFields(document)
      const expectedRefs = new Map(before.refs)
      if (edit.value === undefined) expectedRefs.delete(edit.ref)
      else expectedRefs.set(edit.ref, edit.value)
      document.setIn(['version'], 1)
      if (edit.value === undefined) document.deleteIn(['refs', edit.ref])
      else {
        // The official schema accepts a null/empty refs section. YAML setIn
        // cannot traverse that scalar, so normalize only this admitted empty map.
        const refsNode = document.get('refs', true)
        if (isScalar(refsNode) && refsNode.value === null) document.setIn(['refs'], document.createNode({}))
        document.setIn(['refs', edit.ref], edit.value)
      }
      text = document.toString()
      const after = validate(text)
      // Check the intended ref and every neighboring ref together; an anchor
      // edit can otherwise change another credential even in a valid YAML tree.
      if (!isDeepStrictEqual(expectedRefs, after.refs) || !isDeepStrictEqual(before.records, after.records)
          || !isDeepStrictEqual(beforeForeign, foreignFields(parseDocument(text, options)))) {
        throw invalid('credential update would change unexpected entries')
      }
    }
    if (!problem && migrated === undefined && text === source) return current !== undefined
    if (problem || retiredDetached || (retireLegacyCos && (current !== undefined || migrated !== undefined))) {
      // Backup exact old bytes. Unrecognized damage still fails closed without a replacement.
      await writeFile(`${path}.${randomUUID()}.bak`, Buffer.from(original, 'utf8'), { flag: 'wx', mode: 0o600 })
    }
    // Host writers honor the same lock. Detect external editor changes too,
    // rather than replacing a known stale document after validation and backup.
    if (!isDeepStrictEqual(await readCredentialBytes(path), originalBytes)) {
      throw invalid('credential document changed during update')
    }
    await writeFileAtomic(path, text, { mode: 0o600, dirMode: 0o700 })
    return current !== undefined || retiredDetached
  }, { waitMs: 30_000 })
}

/** Remove only the legacy COS projection and back up its original document. */
export function retireProductCosCredential(home: string): Promise<boolean> {
  return editProductCredential(home, { ref: 'COS_TOKEN', value: undefined }, true)
}
