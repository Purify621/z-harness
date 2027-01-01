/** Account persistence, scope, authorization and stale-write regressions. */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { action } from '../../src/memory-schema.ts'
import { MemoryStore } from '../../src/memory.ts'

const roots: string[] = []
function account() {
  const root = mkdtempSync(join(tmpdir(), 'dsh-memory-'))
  roots.push(root)
  return root
}
const stores = new Set<MemoryStore>()
function open(path = account()) {
  const store = new MemoryStore(path)
  stores.add(store)
  return store
}
afterEach(() => {
  for (const store of stores) store.close()
  stores.clear()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const fact = { op: 'save', project: '', category: 'preference', content: '用户喜欢美式咖啡', pinned: false, topic: 'drink' } as const

describe('product memory', () => {
  it('persists facts and disabled state across restarts without mixing accounts', () => {
    const path = account()
    const first = open(path)
    first.change(fact, 'a/call')
    first.change({ op: 'enable', enabled: false })
    first.close()
    stores.delete(first)
    const second = open(path)
    expect(second.search('', '咖啡', 10, true)).toEqual([])
    expect(() => second.change({ ...fact, content: 'tea' })).toThrow('MEMORY_DISABLED')
    second.change({ op: 'enable', enabled: true })
    expect(second.search('', '喝什么咖啡', 10, true)).toMatchObject([{ content: fact.content, source: 'a/call' }])
    expect(open().view([]).rows).toEqual([])
  })

  it('limits reads to the active project and global facts, even for pinned rows and direct lookup', () => {
    const store = open()
    store.change(fact)
    const id = store.change({ ...fact, project: 'A', pinned: true })!
    expect(store.search('B', '其他', 10, true)).toHaveLength(0)
    expect(store.search('A', '其他', 10, true)).toHaveLength(1)
    expect(store.search('B', '咖啡', 10, false)).toHaveLength(1)
    expect(() => store.lookup('B', id)).toThrow('MEMORY_CONFLICT')
    expect(store.search('A', '咖啡', 1, false)[0]?.id).toBe(id)
  })

  it('reserves pinned facts ahead of keyword hits without widening explicit searches', () => {
    const store = open()
    store.change(fact)
    store.change({ ...fact, pinned: true, topic: 'language', content: '默认用中文' }, 'chat/1')
    expect(store.search('', '咖啡', 1, true)[0]?.topic).toBe('language')
    expect(store.search('', '咖啡', 1, false)[0]?.topic).toBe('drink')
  })

  it('keeps guidance independent and rejects stale edits', () => {
    const store = open()
    const update = { op: 'instructions', about: '产品经理', replies: '中文', revision: 0 } as const
    store.change(update)
    store.change(fact)
    store.change({ op: 'enable', enabled: false })
    store.change({ op: 'clear', generation: store.view([]).generation })
    expect(store.guidance).toEqual({ about: update.about, replies: update.replies, revision: 1 })
    expect(() => store.change(update)).toThrow('MEMORY_CONFLICT')
  })

  it('migrates existing account records and invalidates only affected summaries', () => {
    const path = account()
    const first = open(path)
    first.change(fact, 'chat/1')
    first.close()
    stores.delete(first)
    const db = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(join(path, 'memory.sqlite'))
    db.exec('DROP TABLE guidance; DROP TABLE summaries; PRAGMA user_version=1')
    db.close()
    const store = open(path)
    const { generation, rows: [item] } = store.view([])
    expect(item!.content).toBe(fact.content)
    const entry = { project: '', updated: 1, sections: [{
      category: fact.category, text: '喜欢咖啡', sources: [{ id: item!.id, revision: 1 }],
    }] }
    store.cache(generation, entry)
    store.change({ ...fact, project: 'A' })
    expect(store.view([]).summaries).toEqual([entry])
    store.change({ op: 'pin', id: item!.id, revision: 1, pinned: true })
    expect(store.lookup('', item!.id).source).toBe('chat/1')
    expect(store.view([]).summaries).toEqual([])
    expect(() => { store.cache(generation, entry) }).toThrow('MEMORY_CONFLICT')
    expect(store.view([]).summaries).toEqual([])
  })

  it('updates the index atomically and refuses duplicate topics and stale confirmations', () => {
    const store = open()
    store.change(fact)
    const { generation, rows: [item] } = store.view([])
    expect(() => store.change({ ...fact, content: 'tea' })).toThrow('MEMORY_DUPLICATE')
    store.change({ ...fact, op: 'update', content: '绿茶', id: item!.id, revision: 1 })
    expect(store.search('', '咖啡', 5, false)).toEqual([])
    expect(store.search('', '绿茶', 5, false)[0]?.revision).toBe(2)
    expect(() => store.change({ op: 'forget', id: item!.id, revision: 1 })).toThrow('MEMORY_CONFLICT')
    expect(() => store.change({ op: 'clear', generation })).toThrow('MEMORY_CONFLICT')
    store.change({ op: 'forget', id: item!.id, revision: 2 })
    store.change(fact)
    store.change({ op: 'clear', generation: store.view([]).generation })
    expect(store.view([]).rows).toEqual([])
  })

  it('rejects malformed requests, account overrides and common credential patterns', () => {
    expect(action.safeParse({ ...fact, userId: 'other' }).success).toBe(false)
    expect(action.safeParse({ ...fact, content: ' ' }).success).toBe(false)
    const store = open()
    for (const content of ['密码是 abc', 'API_KEY=abc', 'Bearer 1234']) {
      expect(() => store.change({ ...fact, content })).toThrow('MEMORY_SECRET')
    }
    expect(store.view([]).rows).toEqual([])
  })
})
