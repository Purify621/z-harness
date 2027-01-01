import { describe, expect, it } from 'vitest'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { activeProfileContext, argvProfile, dshHomeDir, profileDir } from '../../src/profile.ts'

describe('activeProfileContext（从模块物理位置识别激活 profile）', () => {
  it('names the profile for a registry install under a profile', () => {
    expect(activeProfileContext('C:/Users/u/.dsh/profiles/desktop/node_modules/dsh-plugin-capabilities/lib/index.js'))
      .toEqual({ profile: 'desktop', profileDirPath: 'C:/Users/u/.dsh/profiles/desktop' })
  })

  it('walks out of a .pnpm virtual store path', () => {
    expect(activeProfileContext('C:/h/profiles/web/node_modules/.pnpm/dsh-plugin-capabilities@0.3.14/node_modules/dsh-plugin-capabilities/lib/index.js'))
      .toEqual({ profile: 'web', profileDirPath: 'C:/h/profiles/web' })
  })

  it('accepts posix separators', () => {
    expect(activeProfileContext('/home/u/.dsh/profiles/work/node_modules/dsh-plugin-capabilities/lib/index.js'))
      .toEqual({ profile: 'work', profileDirPath: '/home/u/.dsh/profiles/work' })
  })

  it('returns undefined outside any profile (development checkout)', () => {
    expect(activeProfileContext('D:/Program/dsh-dosket/dsh-plugin-capabilities/lib/index.js')).toBeUndefined()
    expect(activeProfileContext('/index.js')).toBeUndefined()
  })
})

it('uses an explicit profile flag but rejects missing values and other flags', () => {
  expect(argvProfile(['dsh', '--profile', 'example'])).toBe('example')
  expect(argvProfile(['dsh'])).toBeUndefined()
  expect(argvProfile(['dsh', '--profile'])).toBeUndefined()
  expect(argvProfile(['dsh', '--profile', '--other'])).toBeUndefined()
})

it('resolves an explicitly configured home and its profile directory', () => {
  expect(dshHomeDir('custom')).toBe('custom')
  expect(profileDir('example', 'custom')).toBe(join('custom', 'profiles', 'example'))
  expect(dshHomeDir()).toBe(process.env.DSH_HOME ?? join(homedir(), '.dsh'))
})
