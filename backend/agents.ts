/**
 * Stage 10 — provider keys and one-shot model calls.
 *
 * Keys never live in the library (it syncs through iCloud): a provider row only
 * carries the *name* of an environment variable. This module loads that `.env`
 * from the usual places and answers two questions for the UI:
 *
 *   agents:env   which providers have a key on this machine (never the key)
 *   agents:test  run one tiny chat completion so a binding can be proven
 *
 * The key itself only ever travels to the provider's endpoint.
 */
import type { AgentModel, AgentProvider } from '../src/shared/types'

export interface ProviderKeyStatus {
  id: string
  apiKeyEnv: string
  /** a value for this provider's variable exists on this machine */
  present: boolean
  /** the variable name it was actually found under (may differ in case/typos) */
  matchedEnv: string | null
  source: string | null
}

export interface ModelProbe {
  ok: boolean
  status: number
  ms: number
  /** first N characters of the answer, enough to see the model is real */
  text: string
  error: string
}

const TIMEOUT_MS = 30_000
const PROBE_MAX_CHARS = 400
const PROBE_PROMPT = 'Reply with the single word: ready'

/** `OPENCODER_API_kEY` vs `OPENCODE_API_KEY` — compare without punctuation. */
function canonical(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Minimal .env reader: `KEY=value`, `#` comments, optional quotes. */
export function parseEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const at = line.indexOf('=')
    if (at <= 0) continue
    const key = line.slice(0, at).trim().replace(/^export\s+/, '')
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    let value = line.slice(at + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    env[key] = value
  }
  return env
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
 * Merge the `.env` files this app may see: the working directory (that is the
 * project root under `tinyjs dev`), the per-app data dir (packaged app), and
 * `~/.config/todo/env` for people who would rather keep secrets outside the
 * repo. Process environment wins where it already has the name.
 */
/** The backend's working directory — the project root under `tinyjs dev`. */
function cwdOf(): string {
  try {
    return tjs.cwd
  } catch {
    return ''
  }
}

export async function loadEnv(
  dataDir: string,
  home: string,
): Promise<{ values: Record<string, string>; sources: string[] }> {
  const cwd = cwdOf()
  const candidates = [
    ...(cwd ? [`${cwd}/.env`] : []),
    `${dataDir}/.env`,
    `${home}/.config/todo/env`,
  ]
  const values: Record<string, string> = {}
  const sources: string[] = []
  // Later files win over earlier ones, so the most specific location is last.
  for (const path of candidates) {
    const text = await readIfPresent(path)
    if (!text) continue
    Object.assign(values, parseEnv(text))
    sources.push(path)
  }
  try {
    for (const [key, value] of Object.entries(tjs.env as unknown as Record<string, string>)) {
      if (typeof value === 'string' && !(key in values)) values[key] = value
    }
  } catch {
    // no process env — the .env files are enough
  }
  return { values, sources }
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
): Promise<ProviderKeyStatus[]> {
  const { values, sources } = await loadEnv(dataDir, home)
  return providers.map((provider) => {
    const found = keyFor(provider, values)
    return {
      id: provider.id,
      apiKeyEnv: provider.apiKeyEnv,
      present: Boolean(found.key) || !provider.apiKeyRequired,
      matchedEnv: found.matchedEnv,
      source: found.key ? (sources[0] ?? 'process env') : null,
    }
  })
}

/** One small chat completion — proves endpoint + key + model id together. */
export async function testModel(
  provider: AgentProvider,
  model: AgentModel,
  dataDir: string,
  home: string,
): Promise<ModelProbe> {
  const started = Date.now()
  const { values } = await loadEnv(dataDir, home)
  const { key } = keyFor(provider, values)
  if (!key && provider.apiKeyRequired) {
    return {
      ok: false,
      status: 0,
      ms: 0,
      text: '',
      error: `No key for ${provider.apiKeyEnv} — put it in .env`,
    }
  }

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json',
  }
  if (key) headers.authorization = `Bearer ${key}`
  // OpenRouter asks for these and 400s without them on some routes.
  if (provider.id === 'openrouter') {
    headers['HTTP-Referer'] = 'https://tinyjs.app'
    headers['X-Title'] = 'Todo'
  }

  try {
    const response = await fetch(`${provider.baseURL.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model.providerModelId,
        messages: [{ role: 'user', content: PROBE_PROMPT }],
        max_tokens: 32,
        stream: false,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const body = await response.text()
    const ms = Date.now() - started
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        ms,
        text: '',
        error: `${response.status} ${body.slice(0, 300)}`.trim(),
      }
    }
    let text = ''
    try {
      const parsed = JSON.parse(body) as {
        choices?: { message?: { content?: string } }[]
      }
      text = parsed.choices?.[0]?.message?.content ?? ''
    } catch {
      text = body
    }
    return {
      ok: true,
      status: response.status,
      ms,
      text: text.trim().slice(0, PROBE_MAX_CHARS),
      error: '',
    }
  } catch (error) {
    return {
      ok: false,
      status: 0,
      ms: Date.now() - started,
      text: '',
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
