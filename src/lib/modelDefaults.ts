/**
 * Stage 61 — host/project default model preferences on the page side.
 * Desktop talks to the backend app store; browser preview falls back to
 * localStorage so the settings panel still behaves during development.
 */
import { call, isDesktop } from './bridge'
import {
  applyModelDefaultsPatch,
  normalizeModelDefaults,
  type ModelDefaults,
  type ModelDefaultsPatch,
} from '@/shared/modelSelection'

const LOCAL_KEY = 'todo.modelDefaults'

export async function loadModelDefaults(): Promise<ModelDefaults> {
  if (isDesktop) {
    try {
      return normalizeModelDefaults(await call<unknown>('modelDefaults:get'))
    } catch {
      return normalizeModelDefaults(null)
    }
  }
  try {
    return normalizeModelDefaults(JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null'))
  } catch {
    return normalizeModelDefaults(null)
  }
}

export async function saveModelDefaults(patch: ModelDefaultsPatch): Promise<ModelDefaults> {
  if (isDesktop) {
    try {
      const next = normalizeModelDefaults(await call<unknown>('modelDefaults:set', patch))
      window.dispatchEvent(new CustomEvent('todo:model-defaults'))
      return next
    } catch {
      return loadModelDefaults()
    }
  }
  const next = applyModelDefaultsPatch(await loadModelDefaults(), patch)
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(next))
  } catch {
    // ignore storage refusal; next is still returned for this render
  }
  window.dispatchEvent(new CustomEvent('todo:model-defaults'))
  return next
}
