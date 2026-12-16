import { describe, expect, it } from 'vitest'
import {
  PROVIDER_PRESETS,
  defaultKeyEnv,
  formFromPreset,
  formFromProvider,
  isFormValid,
  isHttpUrl,
  isValidEnvName,
  providerFromForm,
} from '../src/lib/providerWizard'
import { normalizeAgentProvider } from '../src/shared/library'
import { providerVisual } from '../src/lib/providerVisual'
import type { AgentProvider } from '../src/shared/types'

const provider = (over: Partial<AgentProvider> = {}): AgentProvider => ({
  id: 'deepseek',
  name: 'DeepSeek',
  kind: 'openai-compatible',
  baseURL: 'https://api.deepseek.com/v1',
  apiKeyEnv: 'DEEPSEEK_API_KEY',
  apiKeyRequired: true,
  builtin: true,
  order: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
  ...over,
})

describe('provider presets', () => {
  it('has unique ids and valid preset fields', () => {
    expect(new Set(PROVIDER_PRESETS.map((item) => item.id)).size).toBe(PROVIDER_PRESETS.length)
    for (const preset of PROVIDER_PRESETS) {
      expect(isHttpUrl(preset.baseURL), preset.id).toBe(true)
      if (!preset.custom) {
        expect(preset.name.trim(), preset.id).not.toBe('')
        expect(preset.apiKeyEnv, preset.id).not.toBe('')
        expect(isValidEnvName(preset.apiKeyEnv), preset.id).toBe(true)
        expect(preset.sampleModel, preset.id).not.toBe('')
      }
    }
    expect(PROVIDER_PRESETS.map((item) => item.id)).toEqual(
      expect.arrayContaining(['deepseek', 'openrouter', 'ollama', 'opencode', 'custom']),
    )
  })
})

describe('provider wizard helpers', () => {
  it('derives env variable names from names', () => {
    expect(defaultKeyEnv('DeepSeek')).toBe('DEEPSEEK_API_KEY')
    expect(defaultKeyEnv('DeepSeek work')).toBe('DEEPSEEK_WORK_API_KEY')
    expect(defaultKeyEnv('9router')).toBe('PROVIDER_9ROUTER_API_KEY')
    expect(defaultKeyEnv('')).toBe('PROVIDER_API_KEY')
  })

  it('validates URL and env names', () => {
    expect(isHttpUrl('https://api.example.com/v1')).toBe(true)
    expect(isHttpUrl('http://localhost:11434/v1')).toBe(true)
    expect(isHttpUrl('ftp://example.com')).toBe(false)
    expect(isHttpUrl('not-a-url')).toBe(false)
    expect(isValidEnvName('OPENAI_API_KEY')).toBe(true)
    expect(isValidEnvName('_PRIVATE_1')).toBe(true)
    expect(isValidEnvName('1BAD')).toBe(false)
    expect(isValidEnvName('bad-name')).toBe(false)
  })

  it('builds a new provider with a unique id and honours optional fields', () => {
    const form = {
      ...formFromProvider(null),
      ...formFromPreset(PROVIDER_PRESETS[0]),
      displayName: ' Work ',
      accentColor: '#AA00FF',
    }
    const first = providerFromForm(form, null, ['deepseek'])
    expect(first.id).toBe('deepseek-2')
    expect(first.displayName).toBe('Work')
    expect(first.accentColor).toBe('#aa00ff')
    expect(first.builtin).toBe(false)

    const second = providerFromForm(form, null, ['deepseek', 'deepseek-2', 'deepseek-3'])
    expect(second.id).toBe('deepseek-4')
  })

  it('keeps an existing provider id on edit and falls back to derived env', () => {
    const existing = provider({ id: 'deepseek-work', displayName: 'Old' })
    const form = { ...formFromProvider(existing), apiKeyEnv: '', accentColor: 'not-a-colour' }
    const next = providerFromForm(form, existing, [])
    expect(next.id).toBe('deepseek-work')
    expect(next.apiKeyEnv).toBe('DEEPSEEK_API_KEY')
    expect(next.accentColor).toBeUndefined()
    expect(next.displayName).toBe('Old')
  })

  it('checks form validity', () => {
    const form = formFromPreset(PROVIDER_PRESETS[0])
    expect(isFormValid(form)).toBe(true)
    expect(isFormValid({ ...form, name: ' ' })).toBe(false)
    expect(isFormValid({ ...form, baseURL: 'nope' })).toBe(false)
    expect(isFormValid({ ...form, apiKeyEnv: 'bad name' })).toBe(false)
    expect(isFormValid({ ...form, apiKeyEnv: '' })).toBe(true)
  })
})

describe('AgentProvider optional instance fields', () => {
  it('normalizes displayName and a valid accentColor, ignoring junk', () => {
    const normal = normalizeAgentProvider({
      id: 'deepseek',
      name: 'DeepSeek',
      displayName: ' Work ',
      accentColor: '#AbCdEf',
    })
    expect(normal.displayName).toBe('Work')
    expect(normal.accentColor).toBe('#abcdef')
    expect(normal.apiKeyRequired).toBe(true)
    expect(normal.kind).toBe('openai-compatible')

    const legacy = normalizeAgentProvider({ id: 'legacy', name: 'Legacy' })
    expect(legacy.displayName).toBeUndefined()
    expect(legacy.accentColor).toBeUndefined()
    const junk = normalizeAgentProvider({ id: 'x', name: 'X', accentColor: 'red', displayName: 12 })
    expect(junk.accentColor).toBeUndefined()
    expect(junk.displayName).toBeUndefined()
  })

  it('makes providerVisual prefer the explicit accentColor', () => {
    expect(providerVisual(provider({ accentColor: '#123456' })).color).toBe('#123456')
    expect(providerVisual(provider({ accentColor: '#123456' }))).toEqual(
      providerVisual({ id: 'deepseek', name: 'DeepSeek', accentColor: '#123456' }),
    )
  })
})
