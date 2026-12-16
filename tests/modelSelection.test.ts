import { describe, expect, it } from 'vitest'
import {
  BUILTIN_DEFAULT_MODEL_ID,
  applyModelDefaultsPatch,
  normalizeModelDefaults,
  resolveDefaultModel,
} from '../src/shared/modelSelection'
import { applyModelDefaults, resolveModelDefaults } from '../backend/modelDefaults'

describe('resolveDefaultModel', () => {
  it('falls through project override → host default → built-in default', () => {
    expect(
      resolveDefaultModel({
        projectOverride: 'p/model',
        hostDefault: 'h/model',
        builtIn: BUILTIN_DEFAULT_MODEL_ID,
      }),
    ).toEqual({ modelId: 'p/model', source: 'project' })
    expect(
      resolveDefaultModel({ projectOverride: null, hostDefault: 'h/model', builtIn: 'b/model' }),
    ).toEqual({ modelId: 'h/model', source: 'host' })
    expect(
      resolveDefaultModel({ projectOverride: '', hostDefault: '  ', builtIn: 'b/model' }),
    ).toEqual({ modelId: 'b/model', source: 'builtIn' })
    expect(resolveDefaultModel({})).toEqual({ modelId: null, source: 'none' })
  })

  it('trims ids and treats whitespace as unset', () => {
    expect(
      resolveDefaultModel({ projectOverride: ' p/model ', hostDefault: 'h', builtIn: 'b' }),
    ).toEqual({ modelId: 'p/model', source: 'project' })
    expect(
      resolveDefaultModel({ projectOverride: '   ', hostDefault: ' h ', builtIn: 'b' }),
    ).toEqual({ modelId: 'h', source: 'host' })
  })
})

describe('normalizeModelDefaults / applyModelDefaultsPatch', () => {
  it('keeps valid values, trims strings and drops junk', () => {
    expect(
      normalizeModelDefaults({
        host: '  deepseek/deepseek-chat ',
        projects: { p1: ' openrouter/gemma ', p2: '  ', p3: 42, '': 'x' },
      }),
    ).toEqual({ host: 'deepseek/deepseek-chat', projects: { p1: 'openrouter/gemma' } })
    expect(normalizeModelDefaults(null)).toEqual({ host: null, projects: {} })
    expect(normalizeModelDefaults({ host: 3, projects: [] })).toEqual({ host: null, projects: {} })
  })

  it('applies host and project patches without mutating the input', () => {
    const base = normalizeModelDefaults({ host: 'h', projects: { p1: 'm1', p2: 'm2' } })
    const setProject = applyModelDefaultsPatch(base, { projectId: 'p1', modelId: 'm3' })
    expect(setProject).toEqual({ host: 'h', projects: { p1: 'm3', p2: 'm2' } })
    expect(base.projects.p1).toBe('m1')

    const clearProject = applyModelDefaultsPatch(setProject, { projectId: 'p2', modelId: null })
    expect(clearProject.projects).toEqual({ p1: 'm3' })

    const clearHost = applyModelDefaultsPatch(clearProject, { host: null })
    expect(clearHost.host).toBeNull()
    expect(clearHost.projects.p1).toBe('m3')

    expect(applyModelDefaultsPatch(clearHost, { projectId: 'p1', modelId: '' }).projects).toEqual({})
  })
})

describe('backend modelDefaults store', () => {
  const fakeApp = () => {
    const store = new Map<string, unknown>()
    return {
      store: {
        get: async (key: string) => store.get(key) ?? null,
        set: async (key: string, value: unknown) => {
          store.set(key, value)
        },
      },
    } as unknown as TinyApp
  }

  it('persists host and project overrides in the app store', async () => {
    const app = fakeApp()
    expect(await resolveModelDefaults(app)).toEqual({ host: null, projects: {} })
    const next = await applyModelDefaults(app, {
      host: 'deepseek/deepseek-chat',
      projectId: 'p1',
      modelId: 'openrouter/google/gemma-4-31b-it:free',
    })
    expect(next).toEqual({
      host: 'deepseek/deepseek-chat',
      projects: { p1: 'openrouter/google/gemma-4-31b-it:free' },
    })
    expect(await resolveModelDefaults(app)).toEqual(next)
    expect(await applyModelDefaults(app, { projectId: 'p1', modelId: null })).toEqual({
      host: 'deepseek/deepseek-chat',
      projects: {},
    })
  })
})
