import { describe, expect, it } from 'vitest'
import { loginPageDocument } from '../src/login-page.ts'

describe('login page', () => {
  it('shows the account card and leaves loading to the harness boot page', () => {
    const page = loginPageDocument('light', '', '')
    expect(page).toContain('智界 4.0')
    expect(page).toContain('请输入账号 / 手机号')
    expect(page).toContain('请输入密码')
    expect(page).toContain('记住账号')
    expect(page).not.toContain('正在进入')
    expect(page).toContain('type="checkbox" />')
  })

  it('prefills and escapes a remembered account', () => {
    const page = loginPageDocument('dark', 'data:image/png;base64,aa', 'zz"009')
    expect(page).toContain('value="zz&quot;009"')
    expect(page).toContain('checked')
    expect(page).toContain('src="data:image/png;base64,aa"')
    expect(page).toContain('data-theme="dark"')
  })
})
