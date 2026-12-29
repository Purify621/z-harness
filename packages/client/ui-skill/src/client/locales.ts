/** `skill` namespace dictionaries for the dedicated tool row. */

/** Dictionary namespace owned by this plugin. */
export const NS = 'skill'

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'row.title': '加载技能',
  'row.running': '正在加载 skill',
  'row.preparing': '准备加载技能',
  'row.failed': 'skill 加载失败',
  'row.stopped': 'skill 加载已中止',
  'row.instructions': '说明',
  'row.inspect': '查看',
  'menu.userOnly': '仅用户',
  'reference.unavailable': '技能 {name} 不可用，请移除标签或启用技能后重试',
  'reference.checkFailed': '无法检查技能，请重试或移除技能标签后发送',
} satisfies Record<string, string>

/** The skill namespace key union. */
export type SkillKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'row.title': 'Skill',
  'row.running': 'Loading skill',
  'row.preparing': 'Preparing to load a skill',
  'row.failed': 'Skill load failed',
  'row.stopped': 'Skill load stopped',
  'row.instructions': 'Instructions',
  'row.inspect': 'Inspect',
  'menu.userOnly': 'user-only',
  'reference.unavailable': 'Skill {name} is unavailable. Remove the tag or enable the skill and retry.',
  'reference.checkFailed': 'Could not check skills. Retry or remove the skill tags before sending.',
} satisfies Record<SkillKey, string>

/** Japanese copy, checked against the English keys. */
export const ja = {
  'row.title': 'スキル',
  'row.running': 'スキルを読み込み中',
  'row.preparing': 'スキルの読み込みを準備中',
  'row.failed': 'スキルの読み込みに失敗しました',
  'row.stopped': 'スキルの読み込みが停止しました',
  'row.instructions': '手順',
  'row.inspect': '検査',
  'menu.userOnly': 'ユーザー専用',
  'reference.unavailable': 'スキル {name} は利用できません。タグを削除するか有効にして再試行してください。',
  'reference.checkFailed': 'スキルを確認できません。再試行するかタグを削除して送信してください。',
} satisfies Record<keyof typeof en, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  'row.title': 'Habilidad',
  'row.running': 'Habilidad de carga',
  'row.preparing': 'Preparándose para cargar una habilidad',
  'row.failed': 'La carga de habilidades falló',
  'row.stopped': 'Carga de habilidades detenida',
  'row.instructions': 'Instrucciones',
  'row.inspect': 'Inspeccionar',
  'menu.userOnly': 'solo usuario',
  'reference.unavailable': 'La habilidad {name} no está disponible. Quita la etiqueta o activa la habilidad.',
  'reference.checkFailed': 'No se pudieron verificar las habilidades. Reintenta o quita las etiquetas.',
} satisfies Record<keyof typeof en, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  'row.title': 'Compétence',
  'row.running': 'Compétence de chargement',
  'row.preparing': 'Préparation du chargement d’une compétence',
  'row.failed': 'Échec du chargement des compétences',
  'row.stopped': 'Chargement de compétences arrêté',
  'row.instructions': 'Instructions',
  'row.inspect': 'Inspecter',
  'menu.userOnly': 'utilisateur uniquement',
  'reference.unavailable': 'Compétence {name} indisponible. Retirez son étiquette ou activez-la.',
  'reference.checkFailed': 'Vérification impossible. Réessayez ou retirez les étiquettes.',
} satisfies Record<keyof typeof en, string>

/** German dictionary, checked against the English keys. */
export const de = {
  'row.title': 'Geschicklichkeit',
  'row.running': 'Ladefähigkeit',
  'row.preparing': 'Das Laden eines Skills wird vorbereitet',
  'row.failed': 'Das Laden des Skills ist fehlgeschlagen',
  'row.stopped': 'Das Laden der Fertigkeiten wurde gestoppt',
  'row.instructions': 'Anweisungen',
  'row.inspect': 'Inspizieren',
  'menu.userOnly': 'Nur für Benutzer',
  'reference.unavailable': 'Skill {name} ist nicht verfügbar. Entferne das Tag oder aktiviere den Skill.',
  'reference.checkFailed': 'Skills konnten nicht geprüft werden. Erneut versuchen oder Tags entfernen.',
} satisfies Record<keyof typeof en, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'row.title': 'Навык',
  'row.running': 'Загрузка навыка',
  'row.preparing': 'Подготовка к загрузке навыка',
  'row.failed': 'Не удалось загрузить навык',
  'row.stopped': 'Загрузка навыка остановлена',
  'row.instructions': 'Инструкции',
  'row.inspect': 'Просмотреть',
  'menu.userOnly': 'только для пользователей',
  'reference.unavailable': 'Навык {name} недоступен. Удалите метку или включите навык.',
  'reference.checkFailed': 'Не удалось проверить навыки. Повторите попытку или удалите метки.',
} satisfies Record<keyof typeof en, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  'row.title': 'Habilidade',
  'row.running': 'Habilidade de carregamento',
  'row.preparing': 'Preparando-se para carregar uma habilidade',
  'row.failed': 'Falha no carregamento da habilidade',
  'row.stopped': 'Carga de habilidade interrompida',
  'row.instructions': 'Instruções',
  'row.inspect': 'Inspecionar',
  'menu.userOnly': 'somente usuário',
  'reference.unavailable': 'A habilidade {name} está indisponível. Remova a etiqueta ou ative a habilidade.',
  'reference.checkFailed': 'Falha ao verificar habilidades. Tente novamente ou remova as etiquetas.',
} satisfies Record<keyof typeof en, string>
