/**
 * Stage 10 — provider keys and one-shot model calls.
 *
 * Keys never live in the library (it syncs through iCloud): a provider row only
 * carries the *name* of an environment variable. This module loads that value
 * from, in order:
 *
 *   1. the OS secret store, written by the app itself (Stage 58)
 *   2. `.env` files — app data, then the user's config, then the repo in dev
 *   3. the process environment
 *
 * That order is what makes a packaged app work: launched from Finder its cwd is
 * `/`, so a repo `.env` does not exist, but a key pasted into Providers → Keys
 * is kept in the Keychain and found anyway.
 *
 * It answers two questions for the UI:
 *
 *   agents:env   which providers have a key, and where that key came from
 *   agents:test  run one tiny chat completion so a binding can be proven
 *
 * The key itself only ever travels to the provider's endpoint.
 */
import type { AgentModel, AgentProvider } from '../src/shared/types'
import { chatCompletion } from './dispatch'
import { envFileCandidates, parseEnv } from './envFiles'
import { readKeychainKeys } from './providerKeys'

export { parseEnv }

export type EnvOriginKind = 'keychain' | 'file' | 'process'

export interface EnvOrigin {
  kind: EnvOriginKind
  /** the file that supplied the value; null for the keychain and process env */
  path: string | null
}

export interface ProviderKeyStatus {
  id: string
  apiKeyEnv: string
  /** a value for this provider's variable exists on this machine */
  present: boolean
  /** the variable name it was actually found under (may differ in case/typos) */
  matchedEnv: string | null
  /** where the value came from: a file path, or null for keychain / process */
  source: string | null
  sourceKind: EnvOriginKind | null
  /** the app owns this key (keychain, or an `.env` under the app data dir) */
  managed: boolean
}

export interface ModelProbe {
  ok: boolean
  status: number
  ms: number
  /** first N characters of the answer, enough to see the model is real */
  text: string
  error: string
  /** Stage 61 — MISSING_API_KEY / PROVIDER_UNAVAILABLE / MODEL_CALL_FAILED */
  errorCode: string | null
}

export interface ProviderModelInfo {
  id: string
  owned_by?: string
}

export interface ProviderModelsProbe {
  ok: boolean
  status: number
  ms: number
  models: ProviderModelInfo[]
  error: string
  errorCode: string | null
}

export interface LoadedEnv {
  values: Record<string, string>
  /** files that were actually read, in the order they were applied */
  sources: string[]
  /** per variable: which layer answered */
  origins: Record<string, EnvOrigin>
}

const PROBE_MAX_CHARS = 400
const PROBE_PROMPT = 'Reply with the single word: ready'

/** `OPENCODER_API_kEY` vs `OPENCODE_API_KEY` — compare without punctuation. */
function canonical(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

async function readIfPresent(path: string): Promise<string | null> {
  try {
    const bytes = await tjs.readFile(path)
    return new TextDecoder().decode(bytes)
  } catch {
    return null
  }
}

/**
 * The repo root, but only when the backend really runs from it. A packaged app
 * starts with cwd `/`, where no `.env` exists; `tinyjs.json` is what tells the
 * two modes apart, so an unrelated `/.env` is never read.
 */
export async function detectProjectRoot(): Promise<string | null> {
  try {
    const cwd = typeof tjs === 'undefined' ? '' : tjs.cwd
    if (!cwd || cwd === '/') return null
    await tjs.stat(`${cwd}/tinyjs.json`)
    return cwd
  } catch {
    return null
  }
}

/**
 * Merge every layer the app may see. Later layers win: Keychain (an explicit
 * action in the UI) over files, and the user's config over the per-app file,
 * which beats the repo `.env` used during development.
 */
export async function loadEnv(
  dataDir: string,
  home: string,
  app?: TinyApp,
): Promise<LoadedEnv> {
  const projectRoot = await detectProjectRoot()
  const values: Record<string, string> = {}
  const origins: Record<string, EnvOrigin> = {}
  const sources: string[] = []

  for (const candidate of envFileCandidates({ data: dataDir, home, projectRoot })) {
    const text = await readIfPresent(candidate.path)
    if (!text) continue
    for (const [key, value] of Object.entries(parseEnv(text))) {
      values[key] = value
      origins[key] = { kind: 'file', path: candidate.path }
    }
    sources.push(candidate.path)
  }

  for (const [key, value] of Object.entries(await readKeychainKeys(app))) {
    values[key] = value
    origins[key] = { kind: 'keychain', path: null }
  }

  // The process environment fills gaps only: an explicit key always wins.
  try {
    for (const [key, value] of Object.entries(tjs.env as unknown as Record<string, string>)) {
      if (typeof value !== 'string' || key in values) continue
      values[key] = value
      origins[key] = { kind: 'process', path: null }
    }
  } catch {
    // no process env — the files and the keychain are enough
  }

  return { values, sources, origins }
}

/** Key for one provider, tolerating case / punctuation drift in the name. */
export function keyFor(
  provider: AgentProvider,
  values: Record<string, string>,
): { key: string | null; matchedEnv: string | null } {
  const exact = values[provider.apiKeyEnv]
  if (typeof exact === 'string' && exact.length > 0) {
    return { key: exact, matchedEnv: provider.apiKeyEnv }
  }
  const wanted = canonical(provider.apiKeyEnv)
  for (const [name, value] of Object.entries(values)) {
    if (value && canonical(name) === wanted) return { key: value, matchedEnv: name }
  }
  // Last resort: a variable named for this provider and clearly a key
  // (`OPENCODER_API_kEY` for `OPENCODE_API_KEY` — a typo in someone's .env).
  const prefix = canonical(provider.id)
  for (const [name, value] of Object.entries(values)) {
    const candidate = canonical(name)
    if (value && candidate.startsWith(prefix) && candidate.endsWith('apikey')) {
      return { key: value, matchedEnv: name }
    }
  }
  return { key: null, matchedEnv: null }
}

export async function providerStatuses(
  providers: AgentProvider[],
  dataDir: string,
  home: string,
  app?: TinyApp,
): Promise<ProviderKeyStatus[]> {
  const { values, origins } = await loadEnv(dataDir, home, app)
  return providers.map((provider) => {
    const found = keyFor(provider, values)
    const origin = found.matchedEnv ? origins[found.matchedEnv] : undefined
    return {
      id: provider.id,
      apiKeyEnv: provider.apiKeyEnv,
      present: Boolean(found.key) || !provider.apiKeyRequired,
      matchedEnv: found.matchedEnv,
      source: origin?.path ?? null,
      sourceKind: origin?.kind ?? null,
      managed:
        origin?.kind === 'keychain' ||
        Boolean(origin?.kind === 'file' && origin.path?.startsWith(`${dataDir}/`)),
    }
  })
}

/** One small chat completion — proves endpoint + key + model id together. */
export async function testModel(
  provider: AgentProvider,
  model: AgentModel,
  dataDir: string,
  home: string,
  app?: TinyApp,
): Promise<ModelProbe> {
  const { values } = await loadEnv(dataDir, home, app)
  const { key } = keyFor(provider, values)
  if (!key && provider.apiKeyRequired) {
    return {
      ok: false,
      status: 0,
      ms: 0,
      text: '',
      error: `No key for ${provider.apiKeyEnv} — add it under Providers → Keys`,
      errorCode: 'MISSING_API_KEY',
    }
  }
  const result = await chatCompletion(
    provider,
    model,
    key,
    [{ role: 'user', content: PROBE_PROMPT }],
    30_000,
  )
  return {
    ok: result.ok,
    status: result.status,
    ms: result.ms,
    text: result.text.trim().slice(0, PROBE_MAX_CHARS),
    error: result.error,
    errorCode: result.errorCode,
  }
}

const MODELS_TIMEOUT_MS = 15_000
const MODELS_MAX = 500

/**
 * Stage 61 — GET {baseURL}/models to discover what a provider offers. The key
 * is resolved here in the backend and only used for the outbound request; the
 * response returns ids and owners, never the key.
 */
export async function listProviderModels(
  provider: AgentProvider,
  dataDir: string,
  home: string,
  app?: TinyApp,
): Promise<ProviderModelsProbe> {
  const { values } = await loadEnv(dataDir, home, app)
  const { key } = keyFor(provider, values)
  if (!key && provider.apiKeyRequired) {
    return {
      ok: false,
      status: 0,
      ms: 0,
      models: [],
      error: `No key for ${provider.apiKeyEnv} — add it under Providers → Keys`,
      errorCode: 'MISSING_API_KEY',
    }
  }

  const started = Date.now()
  const headers: Record<string, string> = { accept: 'application/json' }
  if (key) headers.authorization = `Bearer ${key}`
  if (provider.id === 'openrouter') {
    headers['HTTP-Referer'] = 'https://tinyjs.app'
    headers['X-Title'] = 'Todo'
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), MODELS_TIMEOUT_MS)
  try {
    const response = await fetch(`${provider.baseURL.replace(/\/+$/, '')}/models`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    })
    const body = await response.text()
    const ms = Date.now() - started
    if (!response.ok) {
      const errorCode =
        response.status === 401 || response.status === 403
          ? 'MISSING_API_KEY'
          : response.status === 429 || response.status >= 500
            ? 'PROVIDER_UNAVAILABLE'
            : 'MODEL_CALL_FAILED'
      return { ok: false, status: response.status, ms, models: [], error: body.slice(0, 400), errorCode }
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(body)
    } catch {
      return {
        ok: false,
        status: response.status,
        ms,
        models: [],
        error: 'Provider returned a non-JSON model list',
        errorCode: 'MODEL_CALL_FAILED',
      }
    }
    const raw = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { data?: unknown }).data)
        ? ((parsed as { data: unknown[] }).data)
        : null
    if (!raw) {
      return {
        ok: false,
        status: response.status,
        ms,
        models: [],
        error: 'Provider response has no model list',
        errorCode: 'MODEL_CALL_FAILED',
      }
    }
    const seen = new Set<string>()
    const models: ProviderModelInfo[] = []
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object' || models.length >= MODELS_MAX) continue
      const record = entry as { id?: unknown; owned_by?: unknown }
      if (typeof record.id !== 'string' || !record.id.trim() || seen.has(record.id.trim())) continue
      const id = record.id.trim()
      seen.add(id)
      models.push({
        id,
        ...(typeof record.owned_by === 'string' && record.owned_by ? { owned_by: record.owned_by } : {}),
      })
    }
    return { ok: true, status: response.status, ms, models, error: '', errorCode: null }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      status: 0,
      ms: Date.now() - started,
      models: [],
      error: message,
      errorCode: 'PROVIDER_UNAVAILABLE',
    }
  } finally {
    clearTimeout(timer)
  }
}
