import { describe, expect, it } from 'vitest'
import { SCOPE_EXPLAIN_MESSAGES, SETTINGS_SECTIONS, getSettingsSection, type SettingScope } from '../src/components/settings/registry'
import { translate } from '../src/i18n/translations'

const SCOPES: SettingScope[] = ['device', 'sync', 'host', 'mixed', 'none']

describe('settings registry', () => {
  it('has unique section ids and a valid scope', () => {
    const ids = SETTINGS_SECTIONS.map((section) => section.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const section of SETTINGS_SECTIONS) {
      expect(SCOPES).toContain(section.scope)
      expect(section.icon).toBeTruthy()
    }
  })

  it('resolves every label and hint in both languages', () => {
    for (const section of SETTINGS_SECTIONS) {
      for (const key of [section.labelKey, section.hintKey]) {
        expect(translate('en', key), `en:${key}`).not.toBe(key)
        expect(translate('zh', key), `zh:${key}`).not.toBe(key)
      }
    }
  })

  it('resolves every scope label and explanation', () => {
    for (const scope of SCOPES) {
      const key = `settings.scope.${scope}` as const
      expect(translate('en', key)).not.toBe(key)
      expect(translate('zh', key)).not.toBe(key)
      const messages = SCOPE_EXPLAIN_MESSAGES[scope]
      for (const explainKey of [messages.where, messages.sync, messages.source]) {
        expect(translate('en', explainKey), `en:${explainKey}`).not.toBe(explainKey)
        expect(translate('zh', explainKey), `zh:${explainKey}`).not.toBe(explainKey)
      }
    }
  })

  it('falls back to the first section for an unknown id', () => {
    expect(getSettingsSection('missing' as never)).toBe(SETTINGS_SECTIONS[0])
  })
})
