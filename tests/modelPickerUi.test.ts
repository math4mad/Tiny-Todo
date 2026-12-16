import { describe, expect, it } from 'vitest'
import { formatContextWindow, pickerOptions, pickerRows, pickerSections } from '../src/lib/modelPicker'
import { hashText, providerVisual } from '../src/lib/providerVisual'
import { normalizeModelIds, normalizeModelPrefs } from '../src/shared/modelPrefs'
import { searchSettings } from '../src/components/settings/settingsSearch'
import { SETTINGS_SECTIONS, SETTINGS_GROUPS } from '../src/components/settings/registry'
import { translate } from '../src/i18n/translations'
import { uiActions, uiReducer } from '../src/store/uiSlice'
import type { AgentModel, AgentProvider } from '../src/shared/types'

const provider = (id: string, name: string, order = 0): AgentProvider => ({
  id,
  name,
  kind: 'openai-compatible',
  baseURL: `https://${id}.example/v1`,
  apiKeyEnv: `${id.toUpperCase()}_API_KEY`,
  apiKeyRequired: true,
  builtin: false,
  order,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
})

const model = (
  providerId: string,
  providerModelId: string,
  label: string,
  order = 0,
  extra: Partial<AgentModel> = {},
): AgentModel => ({
  id: `${providerId}/${providerModelId}`,
  providerId,
  providerModelId,
  label,
  billing: 'free',
  enabled: true,
  builtin: false,
  order,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
  ...extra,
})

/* --------------------------------------------------------- providerVisual */

describe('providerVisual', () => {
  it('derives a stable colour and initial from the provider', () => {
    const shape = { id: 'deepseek', name: 'DeepSeek' }
    expect(hashText('deepseek')).toBe(hashText('deepseek'))
    const first = providerVisual(shape)
    expect(first).toEqual(providerVisual({ ...shape }))
    expect(first.color).toMatch(/^#[0-9a-f]{6}$/)
    expect(first.initial).toBe('D')
  })

  it('prefers a valid explicit accentColor and ignores junk', () => {
    expect(providerVisual({ id: 'a', name: 'A', accentColor: '#AA00FF' }).color).toBe('#aa00ff')
    const fallback = providerVisual({ id: 'a', name: 'A', accentColor: 'red' })
    expect(fallback.color).toBe(providerVisual({ id: 'a', name: 'A' }).color)
  })

  it('takes the first letter or digit, falling back to the id', () => {
    expect(providerVisual({ id: 'x', name: '  9router' }).initial).toBe('9')
    expect(providerVisual({ id: 'ollama', name: '   ' }).initial).toBe('O')
    expect(providerVisual({ id: '', name: '' }).initial).toBe('?')
  })
})

/* ------------------------------------------------------------ modelPrefs */

describe('normalizeModelPrefs', () => {
  it('drops junk, blanks and duplicates', () => {
    expect(normalizeModelIds(['a', 'a', ' ', 3, null, 'b'])).toEqual(['a', 'b'])
    expect(normalizeModelIds('a')).toEqual([])
    expect(normalizeModelPrefs({ favoriteModelIds: ['a'], hiddenModelIds: ['a', 'b'] })).toEqual({
      favoriteModelIds: ['a'],
      hiddenModelIds: ['a', 'b'],
    })
    expect(normalizeModelPrefs(null)).toEqual({ favoriteModelIds: [], hiddenModelIds: [] })
  })
})

/* ------------------------------------------------------- uiSlice actions */

describe('model picker prefs in uiSlice', () => {
  const fresh = () => uiReducer(undefined, { type: '@@init' })

  it('toggles favourites and hidden ids independently', () => {
    let state = uiReducer(fresh(), uiActions.toggleFavoriteModel('m1'))
    state = uiReducer(state, uiActions.toggleFavoriteModel('m2'))
    state = uiReducer(state, uiActions.toggleHiddenModel('m2'))
    expect(state.favoriteModelIds).toEqual(['m1', 'm2'])
    expect(state.hiddenModelIds).toEqual(['m2'])

    state = uiReducer(state, uiActions.toggleFavoriteModel('m1'))
    state = uiReducer(state, uiActions.toggleHiddenModel('m2'))
    expect(state.favoriteModelIds).toEqual(['m2'])
    expect(state.hiddenModelIds).toEqual([])
  })

  it('hydrates from the device store and cleans dirty values', () => {
    const state = uiReducer(
      fresh(),
      uiActions.hydrateModelPrefs({
        favoriteModelIds: ['m1', 'm1', 3],
        hiddenModelIds: 'nope',
      }),
    )
    expect(state.favoriteModelIds).toEqual(['m1'])
    expect(state.hiddenModelIds).toEqual([])
  })
})

/* ------------------------------------------------------------ modelPicker */

describe('pickerRows', () => {
  const providers = [provider('p1', 'Alpha', 1), provider('p2', 'Beta', 2)]
  const models = [
    model('p1', 'chat', 'Chat'),
    model('p1', 'coder', 'Alpha Coder'),
    model('p2', 'gemma', 'Gemma'),
  ]

  it('filters by label, model id and provider name', () => {
    expect(pickerRows({ models, providers, query: 'coder' }).map((r) => r.model.id)).toEqual([
      'p1/coder',
    ])
    expect(pickerRows({ models, providers, query: 'gemma' }).map((r) => r.model.id)).toEqual([
      'p2/gemma',
    ])
    expect(pickerRows({ models, providers, query: 'beta' }).map((r) => r.model.id)).toEqual([
      'p2/gemma',
    ])
    expect(pickerRows({ models, providers, query: 'nothing' })).toEqual([])
  })

  it('orders label hits before id hits before provider-only hits', () => {
    const rows = pickerRows({
      models: [
        model('p1', 'alpha', 'Zed'),
        model('p1', 'beta', 'Alpha Two'),
        model('p3', 'gamma', 'Gamma'),
      ],
      providers: [...providers, provider('p3', 'Alpha Labs', 3)],
      query: 'alpha',
    })
    expect(rows.map((r) => r.model.id)).toEqual(['p1/beta', 'p1/alpha', 'p3/gamma'])
  })

  it('marks favourites and hides hidden models unless asked', () => {
    const rows = pickerRows({ models, providers, favoriteIds: ['p1/chat'], hiddenIds: ['p2/gemma'] })
    expect(rows.map((r) => r.model.id)).toEqual(['p1/chat', 'p1/coder'])
    expect(rows[0].favorite).toBe(true)
    const withHidden = pickerRows({
      models,
      providers,
      hiddenIds: ['p2/gemma'],
      includeHidden: true,
    })
    expect(withHidden.find((r) => r.model.id === 'p2/gemma')?.hidden).toBe(true)
  })

  it('keeps provider order', () => {
    const rows = pickerRows({
      models: [model('p2', 'b', 'B'), model('p1', 'a', 'A')],
      providers: [provider('p1', 'Alpha', 1), provider('p2', 'Beta', 2)],
    })
    expect(rows.map((r) => r.model.id)).toEqual(['p1/a', 'p2/b'])
  })
})

describe('pickerSections / pickerOptions', () => {
  const providers = [provider('p1', 'Alpha', 1), provider('p2', 'Beta', 2)]
  const rows = pickerRows({
    models: [model('p1', 'a', 'A'), model('p1', 'b', 'B'), model('p2', 'c', 'C')],
    providers,
    favoriteIds: ['p2/c'],
  })
  const sections = pickerSections({ rows, providers, favoriteIds: ['p2/c'] })

  it('puts favourites first and removes them from provider groups', () => {
    expect(sections.map((s) => s.id)).toEqual(['favorites', 'p1'])
    expect(sections[0].rows.map((r) => r.model.id)).toEqual(['p2/c'])
    expect(sections[1].rows.map((r) => r.model.id)).toEqual(['p1/a', 'p1/b'])
  })

  it('prepends the default option only when allowed and not searching', () => {
    const options = pickerOptions({ sections, allowDefault: true, hasQuery: false })
    expect(options.map((o) => o.key)).toEqual(['__default__', 'p2/c', 'p1/a', 'p1/b'])
    expect(options[0].row).toBeNull()
    expect(pickerOptions({ sections, allowDefault: true, hasQuery: true })[0].key).toBe('p2/c')
    expect(pickerOptions({ sections, allowDefault: false, hasQuery: false })[0].key).toBe('p2/c')
  })
})

describe('formatContextWindow', () => {
  it('formats tokens compactly', () => {
    expect(formatContextWindow(128000)).toBe('128k')
    expect(formatContextWindow(4096)).toBe('4k')
    expect(formatContextWindow(1048576)).toBe('1M')
    expect(formatContextWindow(2000000)).toBe('2M')
    expect(formatContextWindow(undefined)).toBeNull()
    expect(formatContextWindow(0)).toBeNull()
  })
})

/* ---------------------------------------------------------- settingsSearch */

describe('searchSettings', () => {
  const en = (key: Parameters<typeof translate>[1]) => translate('en', key)
  const zh = (key: Parameters<typeof translate>[1]) => translate('zh', key)

  it('returns every section in registry order for an empty query', () => {
    expect(searchSettings('  ', SETTINGS_SECTIONS, en)).toEqual(SETTINGS_SECTIONS)
  })

  it('matches the label first', () => {
    const hits = searchSettings('appear', SETTINGS_SECTIONS, en)
    expect(hits[0].id).toBe('appearance')
  })

  it('matches translated keywords in both languages', () => {
    expect(searchSettings('dark', SETTINGS_SECTIONS, en).map((s) => s.id)).toContain('appearance')
    expect(searchSettings('密钥', SETTINGS_SECTIONS, zh).map((s) => s.id)).toContain('agent')
    expect(searchSettings('快捷键', SETTINGS_SECTIONS, zh).map((s) => s.id)).toContain('shortcuts')
  })

  it('returns nothing for an unknown term and keeps registry order on ties', () => {
    expect(searchSettings('zzzz-nothing', SETTINGS_SECTIONS, en)).toEqual([])
    const ties = [
      { ...SETTINGS_SECTIONS[4], id: 'storage' as const },
      { ...SETTINGS_SECTIONS[4], id: 'sync' as const },
    ]
    expect(searchSettings('data', ties, en).map((s) => s.id)).toEqual(['storage', 'sync'])
  })

  it('ranks a label prefix hit above a keyword hit', () => {
    // "Keyboard" starts with "key"; Agents & MCP only lists "key" in keywords.
    const hits = searchSettings('key', SETTINGS_SECTIONS, en).map((s) => s.id)
    expect(hits).toContain('agent')
    expect(hits.indexOf('shortcuts')).toBeLessThan(hits.indexOf('agent'))
    // "Data & storage" contains "storage"; its own label hit still wins.
    expect(searchSettings('storage', SETTINGS_SECTIONS, en)[0].id).toBe('storage')
  })

  it('every group and keyword key resolves in both languages', () => {
    const groupIds = new Set(SETTINGS_GROUPS.map((group) => group.id))
    for (const group of SETTINGS_GROUPS) {
      expect(translate('en', group.labelKey)).not.toBe(group.labelKey)
      expect(translate('zh', group.labelKey)).not.toBe(group.labelKey)
    }
    for (const section of SETTINGS_SECTIONS) {
      expect(groupIds.has(section.group)).toBe(true)
      for (const key of section.keywords ?? []) {
        expect(translate('en', key), `en:${key}`).not.toBe(key)
        expect(translate('zh', key), `zh:${key}`).not.toBe(key)
      }
    }
  })
})
