/** tiny API handlers: host/project default model preferences (machine-local). */
import { applyModelDefaults, resolveModelDefaults } from '../modelDefaults'
import type { ModelDefaultsPatch } from '../../src/shared/modelSelection'

export const modelDefaultsApi: Record<string, TinyApiHandler> = {
  'modelDefaults:get': async (_params: unknown, app: TinyApp) => resolveModelDefaults(app),
  'modelDefaults:set': async (patch: ModelDefaultsPatch, app: TinyApp) =>
    applyModelDefaults(app, patch ?? {}),
}
