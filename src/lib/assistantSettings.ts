/** P1-3 — page-side assistant settings (app store on desktop, localStorage fallback). */
import { call, isDesktop } from './bridge'
import {
  DEFAULT_ASSISTANT_SETTINGS,
  applyAssistantSettingsPatch,
  normalizeAssistantSettings,
  type AssistantSettings,
  type AssistantSettingsPatch,
} from '@/shared/assistantSettings'

const LOCAL_KEY = 'todo.assistant.settings'

/** Last settings read/saved this session, for non-React helpers (TTS / proactive). */
let cached: AssistantSettings = DEFAULT_ASSISTANT_SETTINGS

export function cachedAssistantSettings(): AssistantSettings {
  return cached
}

export async function loadAssistantSettings(): Promise<AssistantSettings> {
  if (isDesktop) {
    try {
      cached = normalizeAssistantSettings(await call<unknown>('assistant:settings'))
      return cached
    } catch {
      return cached
    }
  }
  try {
    cached = normalizeAssistantSettings(JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null'))
  } catch {
    cached = normalizeAssistantSettings(null)
  }
  return cached
}

export async function saveAssistantSettings(
  patch: AssistantSettingsPatch,
): Promise<AssistantSettings> {
  if (isDesktop) {
    try {
      cached = normalizeAssistantSettings(await call<unknown>('assistant:setSettings', patch))
      return cached
    } catch {
      return loadAssistantSettings()
    }
  }
  const next = applyAssistantSettingsPatch(cached, patch)
  cached = next
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(next))
  } catch {
    // ignore storage refusal; next is still returned
  }
  return next
}

export interface AssistantHotkeyStatus {
  enabled: boolean
  combo: string
  registered: boolean
  reason: '' | 'disabled' | 'invalid' | 'conflict' | 'unsupported'
}

const HOTKEY_OFF: AssistantHotkeyStatus = {
  enabled: false,
  combo: '',
  registered: false,
  reason: 'disabled',
}

/** Backend registration status (P2-1); browsers report it as off. */
export async function loadAssistantHotkeyStatus(): Promise<AssistantHotkeyStatus> {
  if (!isDesktop) return HOTKEY_OFF
  try {
    const result = await call<AssistantHotkeyStatus>('assistant:hotkeyStatus')
    return result && typeof result === 'object' ? result : HOTKEY_OFF
  } catch {
    return HOTKEY_OFF
  }
}

export { applyAssistantSettingsPatch, normalizeAssistantSettings }
