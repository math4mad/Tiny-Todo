/** P1-3 — page-side assistant settings (app store on desktop, localStorage fallback). */
import { call, isDesktop } from './bridge'
import {
  applyAssistantSettingsPatch,
  normalizeAssistantSettings,
  type AssistantSettings,
  type AssistantSettingsPatch,
} from '@/shared/assistantSettings'

const LOCAL_KEY = 'todo.assistant.settings'

export async function loadAssistantSettings(): Promise<AssistantSettings> {
  if (isDesktop) {
    try {
      return normalizeAssistantSettings(await call<unknown>('assistant:settings'))
    } catch {
      return normalizeAssistantSettings(null)
    }
  }
  try {
    return normalizeAssistantSettings(JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null'))
  } catch {
    return normalizeAssistantSettings(null)
  }
}

export async function saveAssistantSettings(
  patch: AssistantSettingsPatch,
): Promise<AssistantSettings> {
  if (isDesktop) {
    try {
      return normalizeAssistantSettings(await call<unknown>('assistant:setSettings', patch))
    } catch {
      return loadAssistantSettings()
    }
  }
  const next = applyAssistantSettingsPatch(await loadAssistantSettings(), patch)
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(next))
  } catch {
    // ignore storage refusal; next is still returned
  }
  return next
}

export { applyAssistantSettingsPatch, normalizeAssistantSettings }
