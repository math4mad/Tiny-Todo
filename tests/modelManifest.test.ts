import { describe, expect, it } from 'vitest'
import {
  MODEL_CAPABILITIES,
  MODEL_MANIFEST_UPDATED_AT,
  manifestModels,
  mergeModelManifest,
} from '../src/lib/modelManifest'
import { entitiesActions, entitiesReducer } from '../src/store/librarySlice'
import { makeAgentModel } from '../src/lib/agents'
import type { AgentModel } from '../src/shared/types'

function make(over: Partial<AgentModel> & Pick<AgentModel, 'providerId' | 'providerModelId'>): AgentModel {
  return makeAgentModel({
    label: over.providerModelId,
    billing: 'free',
    builtin: true,
    ...over,
  })
}

describe('model manifest', () => {
  it('ships every default model with its declared capabilities', () => {
    const models = manifestModels()
    expect(models.length).toBeGreaterThan(5)
    const chat = models.find((model) => model.id === 'deepseek/deepseek-chat')
    expect(chat?.efforts).toEqual(['low', 'medium', 'high'])
    expect(chat?.supportsReasoning).toBe(true)
    const gemma = models.find((model) => model.id === 'openrouter/google/gemma-4-31b-it:free')
    expect(gemma?.efforts).toEqual(['low', 'medium'])
    const qwen = models.find((model) => model.id === 'ollama/qwen2.5-coder:7b')
    expect(qwen?.supportsReasoning).toBe(false)
    expect(qwen?.efforts).toBeUndefined()
    for (const model of models) {
      expect(model.builtin).toBe(true)
      expect(MODEL_CAPABILITIES[model.id] || model.efforts === undefined).toBeTruthy()
    }
  })

  it('returns fresh arrays so mutating a manifest copy never leaks', () => {
    const first = manifestModels()
    first[0].efforts?.push('high')
    const second = manifestModels()
    expect(second[0].efforts).not.toBe(first[0].efforts)
  })
})

describe('mergeModelManifest', () => {
  const stamp = '2026-12-16T00:00:00.000Z'
  const manifest = manifestModels()

  it('fills missing capability fields without overwriting user edits', () => {
    const existing: AgentModel[] = [
      {
        ...make({ providerId: 'deepseek', providerModelId: 'deepseek-chat' }),
        label: 'My Chat',
        billing: 'paid',
        order: 9,
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    ]
    const result = mergeModelManifest(existing, manifest, stamp)
    const chat = result.models.find((model) => model.id === 'deepseek/deepseek-chat')!
    expect(chat.label).toBe('My Chat')
    expect(chat.billing).toBe('paid')
    expect(chat.order).toBe(9)
    expect(chat.updatedAt).toBe(stamp)
    expect(chat.efforts).toEqual(['low', 'medium', 'high'])
    expect(chat.supportsReasoning).toBe(true)
    expect(result.patched).toBe(1)
    expect(result.added).toBe(manifest.length - 1)
    // existing untouched objects keep their fields
    expect(existing[0].efforts).toBeUndefined()
    // appended models come after the current max order
    const added = result.models.filter((model) => model.id !== 'deepseek/deepseek-chat')
    expect(Math.min(...added.map((model) => model.order))).toBe(10)
  })

  it('is idempotent once merged', () => {
    const first = mergeModelManifest([], manifest, stamp)
    expect(first.added).toBe(manifest.length)
    const second = mergeModelManifest(first.models, manifest, stamp)
    expect(second.added).toBe(0)
    expect(second.patched).toBe(0)
    expect(second.models).toEqual(first.models)
  })

  it('does not resurrect a deleted built-in or overwrite an explicit capability', () => {
    const deleted = {
      ...make({ providerId: 'deepseek', providerModelId: 'deepseek-chat' }),
      deletedAt: stamp,
    }
    const customCaps: AgentModel = {
      ...make({ providerId: 'ollama', providerModelId: 'qwen2.5-coder:7b' }),
      supportsReasoning: true,
      efforts: ['high'],
    }
    const result = mergeModelManifest([deleted, customCaps], manifest, stamp)
    const tombstone = result.models.find((model) => model.id === 'deepseek/deepseek-chat')!
    expect(tombstone.deletedAt).toBe(stamp)
    expect(tombstone.efforts).toBeUndefined()
    const custom = result.models.find((model) => model.id === 'ollama/qwen2.5-coder:7b')!
    expect(custom.supportsReasoning).toBe(true)
    expect(custom.efforts).toEqual(['high'])
  })

  it('keeps the manifest updatedAt stamp stable', () => {
    expect(MODEL_MANIFEST_UPDATED_AT).toBe(stamp)
  })

  it('reducer merges the catalog and preserves a user-edited label', () => {
    let state = entitiesReducer(undefined, { type: '@@init' })
    const edited = {
      ...make({ providerId: 'deepseek', providerModelId: 'deepseek-chat' }),
      label: 'My Chat',
      order: 12,
      billing: 'paid' as const,
    }
    state = entitiesReducer(state, entitiesActions.modelCreated(edited))
    state = entitiesReducer(state, entitiesActions.modelsManifestMerged(manifest))
    const chat = state.agentModels.entities['deepseek/deepseek-chat']!
    expect(chat.label).toBe('My Chat')
    expect(chat.order).toBe(12)
    expect(chat.billing).toBe('paid')
    expect(chat.efforts).toEqual(['low', 'medium', 'high'])
    expect(state.agentModels.entities['ollama/qwen2.5-coder:7b']).toBeTruthy()
    expect(state.agentModels.ids.length).toBe(manifest.length)
  })
})
