/** Product name shared by every shipped UI language. */

const name = '智界4.0'

/** Simplified Chinese dictionary, the key-set source of truth. */
export const zh = {
  name, signedIn: '已登录', settings: '设置', signOut: '登出',
  'cos.panel': '智变系统', 'cos.loading': '正在打开智变系统', 'cos.failed': '智变系统暂时无法打开', 'cos.retry': '重试',
  'cos.unavailable': '请在桌面应用中打开智变系统',
}

/** Brand copy key union. */
export type BrandKey = keyof typeof zh

/** English dictionary. The product name stays untranslated. */
export const en = {
  name, signedIn: 'Signed in', settings: 'Settings', signOut: 'Sign out',
  'cos.panel': 'Zhibian', 'cos.loading': 'Opening Zhibian', 'cos.failed': 'Zhibian could not be opened', 'cos.retry': 'Retry',
  'cos.unavailable': 'Open Zhibian in the desktop app',
} satisfies Record<BrandKey, string>

/** Japanese dictionary. */
export const ja = {
  name, signedIn: 'ログイン済み', settings: '設定', signOut: 'ログアウト',
  'cos.panel': '智変システム', 'cos.loading': '智変システムを開いています', 'cos.failed': '智変システムを開けません', 'cos.retry': '再試行',
  'cos.unavailable': 'デスクトップアプリで智変システムを開いてください',
} satisfies Record<BrandKey, string>

/** Spanish dictionary. */
export const es = {
  name, signedIn: 'Sesión iniciada', settings: 'Configuración', signOut: 'Cerrar sesión',
  'cos.panel': 'Sistema Zhibian', 'cos.loading': 'Abriendo Zhibian', 'cos.failed': 'No se pudo abrir Zhibian', 'cos.retry': 'Reintentar',
  'cos.unavailable': 'Abre Zhibian en la aplicación de escritorio',
} satisfies Record<BrandKey, string>

/** French dictionary. */
export const fr = {
  name, signedIn: 'Connecté', settings: 'Paramètres', signOut: 'Se déconnecter',
  'cos.panel': 'Système Zhibian', 'cos.loading': 'Ouverture de Zhibian', 'cos.failed': 'Zhibian n\'a pas pu s\'ouvrir', 'cos.retry': 'Réessayer',
  'cos.unavailable': 'Ouvrez Zhibian dans l\'application de bureau',
} satisfies Record<BrandKey, string>

/** German dictionary. */
export const de = {
  name, signedIn: 'Angemeldet', settings: 'Einstellungen', signOut: 'Abmelden',
  'cos.panel': 'Zhibian-System', 'cos.loading': 'Zhibian wird geöffnet', 'cos.failed': 'Zhibian konnte nicht geöffnet werden', 'cos.retry': 'Erneut versuchen',
  'cos.unavailable': 'Öffnen Sie Zhibian in der Desktop-App',
} satisfies Record<BrandKey, string>

/** Russian dictionary. */
export const ru = {
  name, signedIn: 'Вход выполнен', settings: 'Настройки', signOut: 'Выйти',
  'cos.panel': 'Система Zhibian', 'cos.loading': 'Открытие Zhibian', 'cos.failed': 'Не удалось открыть Zhibian', 'cos.retry': 'Повторить',
  'cos.unavailable': 'Откройте Zhibian в приложении для компьютера',
} satisfies Record<BrandKey, string>

/** Portuguese dictionary. */
export const pt = {
  name, signedIn: 'Sessão iniciada', settings: 'Configurações', signOut: 'Sair',
  'cos.panel': 'Sistema Zhibian', 'cos.loading': 'Abrindo o Zhibian', 'cos.failed': 'Não foi possível abrir o Zhibian', 'cos.retry': 'Tentar novamente',
  'cos.unavailable': 'Abra o Zhibian no aplicativo para desktop',
} satisfies Record<BrandKey, string>
