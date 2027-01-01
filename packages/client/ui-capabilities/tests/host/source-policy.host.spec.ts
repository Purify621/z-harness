/** Local source switches must govern discovery as well as individual loads. */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { mountSources } from '../../src/source-policy.ts'
import type { HostSkill } from '../../src/types.ts'

const homes: string[] = []
afterEach(() => {
  for (const path of homes.splice(0)) rmSync(path, { recursive: true, force: true })
})
function setup() {
  const home = mkdtempSync(join(tmpdir(), 'sources-'))
  homes.push(home)
  const root = join(home, '.workbuddy', 'skills')
  const row = (name: string): HostSkill => ({
    name, description: name, provider: 'test', source: 'custom',
    resourceBase: { kind: 'directory', path: join(root, name) },
    invocation: { userInvocable: true, modelInvocable: true },
  })
  for (const name of ['one', 'two']) {
    mkdirSync(join(root, name), { recursive: true })
    writeFileSync(join(root, name, 'SKILL.md'), 'test')
  }
  let visible: (s: HostSkill) => boolean = () => false
  let loaded: (s: HostSkill) => void = () => {}
  const mount = () => mountSources({
    registerSourceFilter(fn) { visible = fn; return { refresh() {}, dispose() {} } },
    observeLoads(fn) { loaded = fn; return () => {} },
  }, home, home, home)
  return { home, mount, row, visible: (s: HostSkill) => visible(s), loaded: (s: HostSkill) => { loaded(s) } }
}

it('starts with no external mounts and persists a validated subset and load counts', () => {
  const { mount, row, visible, loaded } = setup()
  const sources = mount()
  expect(sources.mounts()).toEqual([])
  expect(visible(row('one'))).toBe(false)
  expect(sources.save('workbuddy', ['../other'])).toBe(false)
  expect(sources.save('workbuddy', ['one'])).toBe(true)
  expect(visible(row('one'))).toBe(true)
  expect(visible(row('two'))).toBe(false)
  loaded(row('one'))
  sources.dispose()
  const again = mount()
  expect(again.stats(row('one'))?.count).toBe(1)
  expect(again.list().find(item => item.id === 'workbuddy')?.value).toEqual(['one'])
  expect(visible(row('two'))).toBe(false)
  expect(again.save('workbuddy', true)).toBe(true)
  expect(visible(row('two'))).toBe(true)
  expect(again.save('workbuddy', false)).toBe(true)
  expect(visible(row('one'))).toBe(false)
  again.dispose()
})

it('honors managed defaults and keeps workspace and personal decisions independent', () => {
  const { home, mount, visible, row } = setup()
  const initial = mount()
  initial.save('workbuddy', true)
  initial.dispose()
  writeFileSync(join(home, 'skill-sources.json'), JSON.stringify({
    version: 1, personal: { enabled: true }, workspace: { enabled: false }, builtin: { enabled: true },
    external: { defaultEnabled: false, allowUserOverride: false },
  }))
  const sources = mount()
  expect(visible(row('one'))).toBe(false)
  expect(sources.save('workbuddy', true)).toBe(false)
  expect(visible({ ...row('one'), source: 'user-dsh' })).toBe(true)
  expect(visible({ ...row('one'), source: 'project-agents' })).toBe(false)
  expect(sources.save('personal', false)).toBe(true)
  expect(visible({ ...row('one'), source: 'user-dsh' })).toBe(false)
  sources.dispose()
})
