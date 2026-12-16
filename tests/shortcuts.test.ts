import { describe, expect, it } from 'vitest'
import {
  SHORTCUTS,
  VIEW_DIGITS,
  formatShortcut,
  shortcutFor,
  shortcutLabel,
  shortcutOs,
} from '../src/shared/shortcuts'
import { messages, translate, type MessageKey } from '../src/i18n/translations'

/**
 * P1-7 — the shortcut map and its documentation.
 *
 * The settings table is generated from `SHORTCUTS`, and the global handler
 * matches through `shortcutFor`, so these tests are about the two ways the
 * list could still lie: duplicate bindings, and rows with no copy.
 */

describe('shortcut bindings', () => {
  it('declares each action once', () => {
    const ids = SHORTCUTS.map((def) => def.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('never binds the same combo twice', () => {
    const combos = SHORTCUTS.filter((def) => !def.range).map(
      (def) => `${def.mod === false ? '' : 'mod+'}${def.shift ? 'shift+' : ''}${def.key}`,
    )
    expect(new Set(combos).size).toBe(combos.length)
  })

  it('resolves the documented combos to their actions', () => {
    expect(shortcutFor({ key: 'k', shift: false })).toBe('palette')
    expect(shortcutFor({ key: 'n', shift: false })).toBe('quickAdd')
    expect(shortcutFor({ key: 'n', shift: true })).toBe('newProject')
    expect(shortcutFor({ key: 'j', shift: false })).toBe('dockAgent')
    expect(shortcutFor({ key: 'f', shift: false })).toBe('search')
    expect(shortcutFor({ key: ',', shift: false })).toBe('settings')
    expect(shortcutFor({ key: 'r', shift: true })).toBe('sync')
    expect(shortcutFor({ key: 'd', shift: true })).toBe('toggleDetail')
    expect(shortcutFor({ key: '[', shift: false })).toBe('back')
    expect(shortcutFor({ key: ']', shift: false })).toBe('forward')
  })

  it('maps digits to the sidebar views', () => {
    for (const digit of VIEW_DIGITS) {
      expect(shortcutFor({ key: digit, shift: false })).toBe('views')
    }
    expect(shortcutFor({ key: '0', shift: false })).toBeNull()
  })

  it('keeps a plain binding working while ⇧ is held', () => {
    // ⌘⇧K used to open the palette; the stricter matcher must not break that.
    expect(shortcutFor({ key: 'k', shift: true })).toBe('palette')
    expect(shortcutFor({ key: 'f', shift: true })).toBe('search')
  })

  it('ignores keys nobody bound', () => {
    expect(shortcutFor({ key: 'q', shift: false })).toBeNull()
    expect(shortcutFor({ key: 'Escape', shift: false })).toBe('close')
  })
})

describe('shortcut labels', () => {
  it('speaks ⌘ on macOS and Ctrl elsewhere', () => {
    const palette = SHORTCUTS.find((def) => def.id === 'palette')!
    const sync = SHORTCUTS.find((def) => def.id === 'sync')!
    expect(formatShortcut(palette, 'mac')).toBe('⌘K')
    expect(formatShortcut(sync, 'mac')).toBe('⌘⇧R')
    expect(formatShortcut(palette, 'other')).toBe('Ctrl+K')
    expect(formatShortcut(sync, 'other')).toBe('Ctrl+Shift+R')
  })

  it('renders the view range and Esc as one glyph', () => {
    const views = SHORTCUTS.find((def) => def.id === 'views')!
    const close = SHORTCUTS.find((def) => def.id === 'close')!
    expect(formatShortcut(views, 'mac')).toBe('⌘1 … ⌘9')
    expect(formatShortcut(close, 'mac')).toBe('Esc')
    const back = SHORTCUTS.find((def) => def.id === 'back')!
    const forward = SHORTCUTS.find((def) => def.id === 'forward')!
    expect(formatShortcut(back, 'mac')).toBe('⌘[')
    expect(formatShortcut(forward, 'mac')).toBe('⌘]')
    expect(formatShortcut(back, 'other')).toBe('Ctrl+[')
  })

  it('detects the platform', () => {
    expect(shortcutOs('MacIntel')).toBe('mac')
    expect(shortcutOs('Win32')).toBe('other')
    expect(shortcutOs(undefined)).toBe('other')
  })

  it('gives the palette a hint for quick add', () => {
    expect(shortcutLabel('quickAdd', 'mac')).toBe('⌘N')
  })
})

describe('shortcut documentation', () => {
  it('has a label and a hint for every action, in both languages', () => {
    for (const def of SHORTCUTS) {
      for (const key of [`shortcut.${def.id}`, `shortcut.${def.id}Hint`]) {
        for (const lang of ['en', 'zh'] as const) {
          expect(messages[lang][key as MessageKey], `${lang} ${key}`).toBeTruthy()
          expect(translate(lang, key as MessageKey)).not.toBe(key)
        }
      }
    }
  })

  it('has copy for each group heading', () => {
    for (const group of ['global', 'task']) {
      const key = `settings.shortcutGroup.${group}` as MessageKey
      expect(messages.en[key]).toBeTruthy()
      expect(messages.zh[key]).toBeTruthy()
    }
  })
})
