/**
 * Stage 61 — machine-local default model preferences (host default +
 * per-project overrides). Stored in the app store, never in the library.
 */
import {
  applyModelDefaultsPatch,
  normalizeModelDefaults,
  type ModelDefaults,
  type ModelDefaultsPatch,
} from '../src/shared/modelSelection'

const DEFAULT_MODEL_KEY = 'agents.defaultModel'

export async function resolveModelDefaults(app: TinyApp): Promise<ModelDefaults> {
  try {
    return normalizeModelDefaults(await app.store.get(DEFAULT_MODEL_KEY))
  } catch {
    return normalizeModelDefaults(null)
  }
}

export async function applyModelDefaults(
  app: TinyApp,
  patch: ModelDefaultsPatch,
): Promise<ModelDefaults> {
  const current = await resolveModelDefaults(app)
  const next = applyModelDefaultsPatch(current, patch ?? {})
  try {
    await app.store.set(DEFAULT_MODEL_KEY, next)
  } catch {
    // the in-memory return is still the best answer for this run
  }
  return next
}
