/**
 * P1-7 — the keyboard map, in one place.
 *
 * Two things used to know about shortcuts: the global handler in `App.tsx` and
 * the user's memory. Now there is a third — the read-only table in 设置 → 快捷键
 * — and it is generated from this file, so the documentation cannot drift from
 * the behaviour: the handler looks bindings up here too.
 *
 * `⌘` is the Apple modifier; everywhere else the same binding renders as `Ctrl`.
 * Nothing here needs a shortcut library: the bindings are single keys plus the
 * platform modifier, which is all a native-feeling desktop app needs, and the
 * task's rule is not to add one.
 */

export type ShortcutOs = 'mac' | 'other'

export type ShortcutId =
  | 'palette'
  | 'quickAdd'
  | 'newProject'
  | 'dockAgent'
  | 'search'
  | 'settings'
  | 'sync'
  | 'views'
  | 'toggleDetail'
  | 'close'
  | 'back'
  | 'forward'

/** 分组只影响设置页的排版顺序。 */
export type ShortcutGroup = 'global' | 'task'

export interface ShortcutDef {
  id: ShortcutId
  /** 匹配用的主键，小写；`,` / `escape` 这类保持原样 */
  key: string
  /** 需要 ⇧ */
  shift?: boolean
  /** 需要 ⌘ / Ctrl；`Escape` 之类是 false */
  mod?: boolean
  group: ShortcutGroup
  /** `⌘1 … ⌘9` 这种区间键，只用于展示与匹配特判 */
  range?: boolean
}

export const SHORTCUTS: readonly ShortcutDef[] = [
  { id: 'palette', key: 'k', group: 'global' },
  { id: 'quickAdd', key: 'n', group: 'global' },
  { id: 'newProject', key: 'n', shift: true, group: 'global' },
  { id: 'dockAgent', key: 'j', group: 'global' },
  { id: 'search', key: 'f', group: 'global' },
  { id: 'settings', key: ',', group: 'global' },
  { id: 'sync', key: 'r', shift: true, group: 'global' },
  { id: 'views', key: '1', range: true, group: 'global' },
  { id: 'back', key: '[', group: 'global' },
  { id: 'forward', key: ']', group: 'global' },
  { id: 'toggleDetail', key: 'd', shift: true, group: 'task' },
  { id: 'close', key: 'escape', mod: false, group: 'global' },
]

/** 侧栏第 n 个视图 = `⌘n`；`1…9` 与 `VIEW_KEYS` 一一对应。 */
export const VIEW_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const

/** 展示用的一小段组合键；`key` 里逗号这类字符保持原样。 */
export function formatShortcut(def: ShortcutDef, os: ShortcutOs): string {
  if (def.range) return os === 'mac' ? '⌘1 … ⌘9' : 'Ctrl+1 … Ctrl+9'
  if (def.key === 'escape') return 'Esc'
  const key = def.key === ',' ? ',' : def.key.toUpperCase()
  const mod = def.mod === false ? '' : os === 'mac' ? '⌘' : 'Ctrl+'
  const shift = def.shift ? (os === 'mac' ? '⇧' : 'Shift+') : ''
  return `${mod}${shift}${key}`
}

/**
 * Which binding (if any) a key press means.
 *
 * Exact modifiers win; holding ⇧ on a plain binding keeps the plain meaning
 * (⌘⇧K still opens the palette, as it always did). `Escape` is answered
 * separately by the global handler: it must check whether the user is typing
 * and whether a popover is open before it closes anything.
 */
export function shortcutFor(keys: { key: string; shift: boolean }): ShortcutId | null {
  const key = keys.key.toLowerCase()
  const match = (shift: boolean) =>
    SHORTCUTS.find((def) => !def.range && def.key === key && Boolean(def.shift) === shift)?.id ??
    null
  const exact = match(keys.shift)
  if (exact) return exact
  const loose = match(false)
  if (loose) return loose
  return (VIEW_DIGITS as readonly string[]).includes(key) ? 'views' : null
}

/** 当前平台：决定 `⌘` 还是 `Ctrl` 的显示。 */
export function shortcutOs(platform: string | undefined): ShortcutOs {
  return platform && /mac|iphone|ipad/i.test(platform) ? 'mac' : 'other'
}

/** 某个动作的显示文案；命令面板的右侧提示与设置表共用。 */
export function shortcutLabel(id: ShortcutId, os: ShortcutOs): string | null {
  const def = SHORTCUTS.find((item) => item.id === id)
  return def ? formatShortcut(def, os) : null
}
