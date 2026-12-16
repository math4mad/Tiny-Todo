/**
 * Stage 61 — provider presets and form helpers for the add-provider wizard.
 * Pure, client-safe, and covered by tests (no store or network side effects).
 */
import type { AgentProvider } from '@/shared/types'
import { uniqueProviderId } from './agents'

export interface ProviderPreset {
  id: string
  /** brand name shown on the preset card (Custom uses `custom: true`) */
  label: string
  custom?: boolean
  name: string
  baseURL: string
  apiKeyEnv: string
  apiKeyRequired: boolean
  /** a small model to try when testing the connection; empty when unknown */
  sampleModel: string
  accentColor?: string
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek',
    baseURL: 'https://api.deepseek.com/v1',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
    apiKeyRequired: true,
    sampleModel: 'deepseek-chat',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter',
    baseURL: 'https://openrouter.ai/api/v1',
    apiKeyEnv: 'OPENROUTER_API_KEY',
    apiKeyRequired: true,
    sampleModel: 'google/gemma-4-31b-it:free',
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    name: 'Ollama (local)',
    baseURL: 'http://localhost:11434/v1',
    apiKeyEnv: 'OLLAMA_API_KEY',
    apiKeyRequired: false,
    sampleModel: 'qwen2.5-coder:7b',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    name: 'OpenCode',
    baseURL: 'https://opencode.ai/inference/openai/v1',
    apiKeyEnv: 'OPENCODER_API_kEY',
    apiKeyRequired: true,
    sampleModel: 'deepseek-v4.1-flash-free',
  },
  {
    id: 'antling',
    label: 'Ant Ling',
    name: 'Ant Ling',
    baseURL: 'https://api.ant-ling.com/v1',
    apiKeyEnv: 'ANTLING_API_KEY',
    apiKeyRequired: true,
    sampleModel: 'ant-ling-large',
  },
  {
    id: 'custom',
    label: 'Custom',
    custom: true,
    name: '',
    baseURL: 'https://api.example.com/v1',
    apiKeyEnv: '',
    apiKeyRequired: true,
    sampleModel: '',
  },
]

export interface ProviderForm {
  name: string
  displayName: string
  baseURL: string
  apiKeyEnv: string
  apiKeyRequired: boolean
  accentColor: string
}

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const HEX = /^#[0-9a-f]{6}$/i

/** `DeepSeek home` → `DEEPSEEK_HOME_API_KEY`. */
export function defaultKeyEnv(name: string): string {
  const upper = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  const base = /^[A-Z_]/.test(upper) && upper ? upper : upper ? `PROVIDER_${upper}` : 'PROVIDER'
  return `${base}_API_KEY`
}

export function isHttpUrl(value: string): boolean {
  const text = value.trim()
  if (!/^https?:\/\//i.test(text)) return false
  try {
    const url = new URL(text)
    return Boolean(url.hostname)
  } catch {
    return false
  }
}

export function isValidEnvName(value: string): boolean {
  return ENV_NAME.test(value.trim())
}

export function formFromProvider(provider: AgentProvider | null): ProviderForm {
  return {
    name: provider?.name ?? '',
    displayName: provider?.displayName ?? '',
    baseURL: provider?.baseURL ?? 'https://api.example.com/v1',
    apiKeyEnv: provider?.apiKeyEnv ?? '',
    apiKeyRequired: provider?.apiKeyRequired ?? true,
    accentColor: provider?.accentColor ?? '',
  }
}

export function formFromPreset(preset: ProviderPreset): ProviderForm {
  return {
    name: preset.name,
    displayName: '',
    baseURL: preset.baseURL,
    apiKeyEnv: preset.apiKeyEnv,
    apiKeyRequired: preset.apiKeyRequired,
    accentColor: preset.accentColor ?? '',
  }
}

/** The provider payload the wizard would save / test with the current form. */
export function providerFromForm(
  form: ProviderForm,
  provider: AgentProvider | null,
  existingIds: Iterable<string>,
): AgentProvider {
  const stamp = new Date().toISOString()
  const name = form.name.trim() || 'Provider'
  const env = form.apiKeyEnv.trim() || defaultKeyEnv(name)
  const accent = form.accentColor.trim()
  const core = {
    name,
    ...(form.displayName.trim() ? { displayName: form.displayName.trim() } : {}),
    ...(HEX.test(accent) ? { accentColor: accent.toLowerCase() } : {}),
    baseURL: form.baseURL.trim() || 'https://api.example.com/v1',
    apiKeyEnv: env,
    apiKeyRequired: form.apiKeyRequired,
  }
  if (provider) {
    return { ...provider, ...core, updatedAt: stamp }
  }
  return {
    id: uniqueProviderId(name, existingIds),
    kind: 'openai-compatible',
    builtin: false,
    order: 0,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...core,
  }
}

export function isFormValid(form: ProviderForm): boolean {
  if (!form.name.trim()) return false
  if (!isHttpUrl(form.baseURL)) return false
  const env = form.apiKeyEnv.trim()
  return !env || isValidEnvName(env)
}
