/** P1-3 — machine-local assistant settings (stored in the app store, never synced). */
export interface AssistantSettings {
  enabled: boolean
  /** null = auto-pick the first ready agent/model. */
  modelId: string | null
  /** allow the model to propose mutating actions (still confirmed before apply). */
  allowWrites: boolean
  /** maximum tool-loop iterations before forcing a final answer. */
  maxSteps: number
  /** reserved for P2 voice output; kept in the same settings record. */
  readAloud: boolean
}

export const DEFAULT_ASSISTANT_SETTINGS: AssistantSettings = {
  enabled: true,
  modelId: null,
  allowWrites: true,
  maxSteps: 4,
  readAloud: false,
}

export const ASSISTANT_MAX_STEPS_MIN = 1
export const ASSISTANT_MAX_STEPS_MAX = 8

function cleanId(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function normalizeAssistantSettings(raw: unknown): AssistantSettings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const steps = Math.round(Number(source.maxSteps))
  return {
    enabled: source.enabled !== false,
    modelId: cleanId(source.modelId),
    allowWrites: source.allowWrites !== false,
    maxSteps:
      Number.isFinite(steps) && steps >= ASSISTANT_MAX_STEPS_MIN
        ? Math.min(ASSISTANT_MAX_STEPS_MAX, steps)
        : DEFAULT_ASSISTANT_SETTINGS.maxSteps,
    readAloud: source.readAloud === true,
  }
}

export interface AssistantSettingsPatch {
  enabled?: boolean
  modelId?: string | null
  allowWrites?: boolean
  maxSteps?: number
  readAloud?: boolean
}

export function applyAssistantSettingsPatch(
  current: AssistantSettings,
  patch: AssistantSettingsPatch,
): AssistantSettings {
  const next: AssistantSettings = { ...current }
  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled
  if (patch.modelId !== undefined) next.modelId = cleanId(patch.modelId)
  if (typeof patch.allowWrites === 'boolean') next.allowWrites = patch.allowWrites
  if (typeof patch.maxSteps === 'number') next.maxSteps = patch.maxSteps
  if (typeof patch.readAloud === 'boolean') next.readAloud = patch.readAloud
  return normalizeAssistantSettings(next)
}
