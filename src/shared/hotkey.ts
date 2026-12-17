/**
 * P2-1 — global assistant hotkey combo helpers.
 *
 * TinyJS registers system-wide hotkeys with combos like `cmd+shift+space`.
 * Settings store the same form; these pure helpers keep validation, the
 * reserved `⌘Space` (Spotlight) guard and display formatting in one place so
 * the settings panel, the backend registration and the tests agree.
 */
import type { ShortcutOs } from './shortcuts'

export const DEFAULT_ASSISTANT_HOTKEY = 'alt+space'

export const ASSISTANT_HOTKEY_PRESETS = [
  'alt+space',
  'cmd+shift+space',
  'alt+shift+space',
  'ctrl+alt+space',
] as const

const MODIFIER_ALIASES: Record<string, 'cmd' | 'ctrl' | 'alt' | 'shift'> = {
  cmd: 'cmd',
  command: 'cmd',
  meta: 'cmd',
  super: 'cmd',
  ctrl: 'ctrl',
  control: 'ctrl',
  alt: 'alt',
  opt: 'alt',
  option: 'alt',
  shift: 'shift',
}

const MODIFIER_ORDER = ['cmd', 'ctrl', 'alt', 'shift'] as const

const NAMED_KEYS: Record<string, string> = {
  space: 'space',
  enter: 'enter',
  return: 'enter',
  tab: 'tab',
  escape: 'escape',
  esc: 'escape',
  backspace: 'backspace',
  delete: 'delete',
  left: 'left',
  right: 'right',
  up: 'up',
  down: 'down',
  comma: ',',
  period: '.',
  slash: '/',
  semicolon: ';',
  '[': '[',
  ']': ']',
  ',': ',',
  '.': '.',
  '/': '/',
  ';': ';',
  '-': '-',
  '=': '=',
}

function normalizeKey(raw: string): string | null {
  const key = raw.trim().toLowerCase()
  if (!key) return null
  if (NAMED_KEYS[key]) return NAMED_KEYS[key]
  if (/^[a-z0-9]$/.test(key)) return key
  if (/^f([1-9]|1[0-9]|20)$/.test(key)) return key
  return null
}

/**
 * Canonical combo (`cmd+shift+space`) or null when the combo is invalid,
 * has no modifier, or is the system-reserved `⌘Space`.
 */
export function normalizeHotkey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const parts = raw
    .trim()
    .toLowerCase()
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length < 2) return null
  const key = normalizeKey(parts[parts.length - 1] ?? '')
  if (!key) return null
  const modifiers = new Set<'cmd' | 'ctrl' | 'alt' | 'shift'>()
  for (const part of parts.slice(0, -1)) {
    const modifier = MODIFIER_ALIASES[part]
    if (!modifier) return null
    modifiers.add(modifier)
  }
  if (modifiers.size === 0) return null
  const ordered = MODIFIER_ORDER.filter((modifier) => modifiers.has(modifier))
  const combo = [...ordered, key].join('+')
  if (combo === 'cmd+space') return null
  return combo
}

/** Stored value, falling back to the default when missing or invalid. */
export function resolveAssistantHotkey(raw: unknown): string {
  return normalizeHotkey(raw) ?? DEFAULT_ASSISTANT_HOTKEY
}

const MAC_MODIFIER_SYMBOL: Record<'cmd' | 'ctrl' | 'alt' | 'shift', string> = {
  cmd: '⌘',
  ctrl: '⌃',
  alt: '⌥',
  shift: '⇧',
}

const OTHER_MODIFIER_LABEL: Record<'cmd' | 'ctrl' | 'alt' | 'shift', string> = {
  cmd: 'Ctrl',
  ctrl: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
}

function displayKey(key: string): string {
  if (key === 'escape') return 'Esc'
  if (key.length === 1) return key.toUpperCase()
  return key.charAt(0).toUpperCase() + key.slice(1)
}

/** Human-readable combo for settings: `⌥Space` on macOS, `Alt+Space` elsewhere. */
export function formatHotkey(combo: string, os: ShortcutOs): string {
  const normalized = normalizeHotkey(combo) ?? combo
  const parts = normalized.split('+')
  const key = displayKey(parts[parts.length - 1] ?? '')
  const modifiers = parts.slice(0, -1) as ('cmd' | 'ctrl' | 'alt' | 'shift')[]
  if (os === 'mac') {
    return `${modifiers.map((modifier) => MAC_MODIFIER_SYMBOL[modifier] ?? '').join('')}${key}`
  }
  return [...modifiers.map((modifier) => OTHER_MODIFIER_LABEL[modifier] ?? ''), key].join('+')
}
