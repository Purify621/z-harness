/** Product name shared by every shipped UI language. */

const name = '智界4.0'

/** Simplified Chinese dictionary, the key-set source of truth. */
export const zh = { name, signedIn: '已登录', settings: '设置', signOut: '登出' }

/** Brand copy key union. */
export type BrandKey = keyof typeof zh

/** English dictionary. The product name stays untranslated. */
export const en = { name, signedIn: 'Signed in', settings: 'Settings', signOut: 'Sign out' } satisfies Record<BrandKey, string>

/** Japanese dictionary. */
export const ja = { name, signedIn: 'ログイン済み', settings: '設定', signOut: 'ログアウト' } satisfies Record<BrandKey, string>

/** Spanish dictionary. */
export const es = { name, signedIn: 'Sesión iniciada', settings: 'Configuración', signOut: 'Cerrar sesión' } satisfies Record<BrandKey, string>

/** French dictionary. */
export const fr = { name, signedIn: 'Connecté', settings: 'Paramètres', signOut: 'Se déconnecter' } satisfies Record<BrandKey, string>

/** German dictionary. */
export const de = { name, signedIn: 'Angemeldet', settings: 'Einstellungen', signOut: 'Abmelden' } satisfies Record<BrandKey, string>

/** Russian dictionary. */
export const ru = { name, signedIn: 'Вход выполнен', settings: 'Настройки', signOut: 'Выйти' } satisfies Record<BrandKey, string>

/** Portuguese dictionary. */
export const pt = { name, signedIn: 'Sessão iniciada', settings: 'Configurações', signOut: 'Sair' } satisfies Record<BrandKey, string>
