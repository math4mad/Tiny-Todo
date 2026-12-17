/** P1-3 — machine-local global assistant settings in the app store. */
import {
  applyAssistantSettingsPatch,
  normalizeAssistantSettings,
  type AssistantSettings,
  type AssistantSettingsPatch,
} from '../src/shared/assistantSettings'

const ASSISTANT_SETTINGS_KEY = 'assistant.settings'

export async function resolveAssistantSettings(app: TinyApp): Promise<AssistantSettings> {
  try {
    return normalizeAssistantSettings(await app.store.get(ASSISTANT_SETTINGS_KEY))
  } catch {
    return normalizeAssistantSettings(null)
  }
}

export async function applyAssistantSettings(
  app: TinyApp,
  patch: AssistantSettingsPatch,
): Promise<AssistantSettings> {
  const current = await resolveAssistantSettings(app)
  const next = applyAssistantSettingsPatch(current, patch ?? {})
  try {
    await app.store.set(ASSISTANT_SETTINGS_KEY, next)
  } catch {
    // in-memory return is still useful for this run
  }
  return next
}
