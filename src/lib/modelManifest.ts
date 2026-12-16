/**
 * Stage 61 — the offline built-in model catalog.
 *
 * `manifestModels()` is the source for what the starter config ships plus the
 * per-model reasoning capabilities the composer uses. `mergeModelManifest` is
 * idempotent and fills only missing entries / missing capability fields, so
 * user edits (labels, order, billing, custom models) are never overwritten.
 */
import { DEFAULT_MODELS } from '@/shared/agents'
import type { AgentModel, ChatEffort } from '@/shared/types'

export const MODEL_MANIFEST_UPDATED_AT = '2026-12-16T00:00:00.000Z'

export interface ModelCapabilities {
  efforts?: ChatEffort[]
  supportsReasoning?: boolean
}

/** Known built-in models: which effort levels they accept / if effort applies. */
export const MODEL_CAPABILITIES: Record<string, ModelCapabilities> = {
  'deepseek/deepseek-chat': { efforts: ['low', 'medium', 'high'], supportsReasoning: true },
  'deepseek/deepseek-reasoner': { efforts: ['low', 'medium', 'high'], supportsReasoning: true },
  'ollama/qwen2.5-coder:7b': { supportsReasoning: false },
  'ollama/llama3.2:3b': { supportsReasoning: false },
  'openrouter/google/gemma-4-31b-it:free': { efforts: ['low', 'medium'] },
  'openrouter/anthropic/claude-sonnet-4.5': {
    efforts: ['low', 'medium', 'high'],
    supportsReasoning: true,
  },
  'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free': { efforts: ['low', 'medium', 'high'] },
  'openrouter/baidu/ernie-5.5-flash-preview:free': { efforts: ['low', 'medium'] },
  'opencode/deepseek-v4.1-flash-free': { efforts: ['low', 'medium', 'high'], supportsReasoning: true },
  'opencode/grok-code-fast-1': { efforts: ['low', 'medium'], supportsReasoning: true },
  'antling/ant-ling-large': { efforts: ['low', 'medium', 'high'], supportsReasoning: true },
}

/** Fresh clone of the built-in catalog (no shared array references). */
export function manifestModels(): AgentModel[] {
  return DEFAULT_MODELS.map((model) => {
    const caps = MODEL_CAPABILITIES[model.id]
    return {
      ...model,
      efforts: caps?.efforts ? [...caps.efforts] : undefined,
      supportsReasoning: caps?.supportsReasoning,
    }
  }).map((model) => {
    // Drop undefined keys so JSON output stays identical to the old shape
    // when a model has no declared capabilities.
    if (model.efforts === undefined) delete model.efforts
    if (model.supportsReasoning === undefined) delete model.supportsReasoning
    return model
  })
}

export interface ManifestMergeResult {
  models: AgentModel[]
  added: number
  patched: number
}

/**
 * Merge the manifest into an existing model list (including tombstones):
 * - existing ids are never replaced; missing capability fields are filled;
 * - tombstones stay tombstones (a deleted built-in is not resurrected);
 * - missing manifest models are appended after the current max order.
 */
export function mergeModelManifest(
  existing: AgentModel[],
  incoming: AgentModel[] = manifestModels(),
  stamp: string = MODEL_MANIFEST_UPDATED_AT,
): ManifestMergeResult {
  const next = existing.map((model) => ({ ...model }))
  const byId = new Map(next.map((model, index) => [model.id, index]))
  let maxOrder = next.reduce((max, model) => Math.max(max, model.order), -1)
  let added = 0
  let patched = 0

  for (const model of incoming) {
    const index = byId.get(model.id)
    if (index === undefined) {
      maxOrder += 1
      next.push({
        ...model,
        efforts: model.efforts ? [...model.efforts] : undefined,
        order: maxOrder,
        createdAt: model.createdAt || stamp,
        updatedAt: stamp,
      })
      byId.set(model.id, next.length - 1)
      added += 1
      continue
    }
    const current = next[index]
    if (current.deletedAt) continue
    const patch: Partial<AgentModel> = {}
    if (current.efforts === undefined && model.efforts !== undefined) {
      patch.efforts = [...model.efforts]
    }
    if (current.supportsReasoning === undefined && model.supportsReasoning !== undefined) {
      patch.supportsReasoning = model.supportsReasoning
    }
    if (Object.keys(patch).length > 0) {
      next[index] = { ...current, ...patch, updatedAt: stamp }
      patched += 1
    }
  }
  return { models: next, added, patched }
}
