/** Login document shown before the harness boot page. */

/**
 * Login document. A remembered account is escaped and prefills the field.
 * @param theme - System appearance.
 * @param logo - Product mark data URL, or an empty string when the file is absent.
 * @param rememberedAccount - Account saved by the checkbox.
 * @returns the HTML document.
 */
export function loginPageDocument(theme: 'dark' | 'light', logo: string, rememberedAccount: string): string {
  const remembered = escapeHtml(rememberedAccount)
  return `<!doctype html>
<html lang="zh-CN" data-theme="${theme}">
<head>
<meta charset="utf-8" />
<title>智界4.0</title>
<style>
  :root { color-scheme: light; --bg: #f7f8fa; --card: #ffffff; --ink: #1f2329; --muted: #8a9099; --line: #e5e6eb; --field: #ffffff; --danger: #d93026; --blue: #1677ff; --blue-hover: #0958d9; }
  :root[data-theme="dark"] { color-scheme: dark; --bg: #1b1b1c; --card: #2c2c2e; --ink: #f9fafb; --muted: #a1a1aa; --line: #3f3f46; --field: #2c2c2e; --danger: #fda29b; --blue: #1677ff; --blue-hover: #4096ff; }
  html, body { height: 100%; }
  body { margin: 0; font: 14px/1.5 "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; color: var(--ink); background: var(--bg); }
  main { box-sizing: border-box; min-height: 100%; display: flex; align-items: center; justify-content: center; padding: 24px; }
  .card { box-sizing: border-box; width: min(400px, 100%); padding: 40px 36px 32px; border-radius: 16px; background: var(--card); box-shadow: 0 8px 28px rgb(15 23 42 / 6%); }
  .brand { display: flex; align-items: center; justify-content: center; gap: 10px; margin: 0 0 28px; }
  .brand img { width: 36px; height: 36px; border-radius: 8px; }
  h1 { margin: 0; font-size: 22px; font-weight: 600; letter-spacing: 0.02em; }
  .field { display: flex; align-items: center; gap: 8px; height: 44px; margin-top: 16px; padding: 0 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--field); }
  .field:focus-within { border-color: var(--blue); }
  .field svg { flex: none; color: var(--muted); }
  input { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; color: inherit; font: inherit; }
  input::placeholder { color: var(--muted); }
  .toggle { display: flex; padding: 0; border: 0; background: transparent; color: var(--muted); cursor: pointer; }
  .toggle .open { display: none; }
  .toggle.is-open .shut { display: none; }
  .toggle.is-open .open { display: block; }
  .remember { display: flex; align-items: center; gap: 8px; margin-top: 16px; color: var(--ink); font-size: 13px; user-select: none; }
  .remember input { flex: none; width: 14px; height: 14px; margin: 0; accent-color: var(--blue); }
  .error { min-height: 20px; margin: 8px 0 0; color: var(--danger); font-size: 13px; }
  button[type="submit"] { width: 100%; height: 44px; margin-top: 8px; border: 0; border-radius: 8px; background: var(--blue); color: #fff; font: inherit; font-weight: 500; cursor: pointer; }
  button[type="submit"]:hover { background: var(--blue-hover); }
  button:disabled { opacity: 0.7; cursor: default; }
</style>
</head>
<body>
<main>
  <section class="card">
    <div class="brand">
      ${logo === '' ? '' : `<img src="${logo}" alt="" />`}
      <h1>智界 4.0</h1>
    </div>
    <form id="login">
      <label class="field">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="5.5" r="2.25" stroke="currentColor" stroke-width="1.4"/><path d="M3.5 13.2c.5-2.2 2.2-3.4 4.5-3.4s4 1.2 4.5 3.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
        <input id="account" name="account" autocomplete="username" placeholder="请输入账号 / 手机号" value="${remembered}" />
      </label>
      <label class="field">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="3.2" y="7" width="9.6" height="6.2" rx="1.2" stroke="currentColor" stroke-width="1.4"/><path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
        <input id="password" name="password" type="password" autocomplete="current-password" placeholder="请输入密码" />
        <button type="button" class="toggle" id="toggle" aria-label="显示密码">
          <svg class="shut" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M1.5 8s2.2-4 6.5-4 6.5 4 6.5 4-2.2 4-6.5 4-6.5-4-6.5-4Z" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="1.8" stroke="currentColor" stroke-width="1.3"/></svg>
          <svg class="open" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2 3.2 14 13.2M6.4 6.6A2 2 0 0 0 8 10a2 2 0 0 0 1.7-.8M3.2 5.2C2.2 6 1.5 7.1 1.5 7.1S3.7 12 8 12c.8 0 1.5-.2 2.1-.5M6.2 4.3C6.8 4.1 7.4 4 8 4c4.3 0 6.5 4 6.5 4s-.4.7-1.2 1.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
        </button>
      </label>
      <label class="remember"><input id="remember" type="checkbox"${remembered === '' ? '' : ' checked'} />记住账号</label>
      <div class="error" id="error" role="alert"></div>
      <button type="submit">登录</button>
    </form>
  </section>
</main>
<script>
  const login = document.getElementById('login')
  const error = document.getElementById('error')
  const toggle = document.getElementById('toggle')
  toggle.addEventListener('click', () => {
    const input = document.getElementById('password')
    const show = input.type === 'password'
    input.type = show ? 'text' : 'password'
    toggle.classList.toggle('is-open', show)
    toggle.setAttribute('aria-label', show ? '隐藏密码' : '显示密码')
  })
  login.addEventListener('submit', async (event) => {
    event.preventDefault()
    error.textContent = ''
    const account = document.getElementById('account').value.trim()
    const password = document.getElementById('password').value
    const remember = document.getElementById('remember').checked
    const button = login.querySelector('button[type="submit"]')
    button.disabled = true
    const result = await window.cosLogin.submit(account, password, remember)
    if (!result.ok) { button.disabled = false; error.textContent = result.message; return }
  })
</script>
</body>
</html>`
}

/** @returns text safe to place in an HTML attribute. */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    if (char === '&') return '&amp;'
    if (char === '<') return '&lt;'
    if (char === '>') return '&gt;'
    if (char === '"') return '&quot;'
    return '&#39;'
  })
}
