/**
 * Stage 58 — the writable half of key storage.
 *
 * The page never sees a key. It posts one to `agents:key:set`; the backend
 * keeps it in the OS secret store (Keychain / Credential Manager / Secret
 * Service) under this app's id, so a packaged app works without a `.env` next
 * to it. When the secret store refuses the write (no keyring, oversized entry)
 * the same value goes to `<data>/.env` with mode 0600 and is reported as such.
 *
 * Both layers are keyed by the variable *name* the provider row already holds
 * (`apiKeyEnv`), so nothing else in the app has to change.
 */
import { exists } from './fsutil'
import {
  envFileCandidates,
  isEnvName,
  parseEnv,
  removeEnvVar,
  upsertEnvVar,
  type EnvFileKind,
} from './envFiles'

/** One Keychain entry holds the map: fewer prompts, one read per launch. */
const SECRET_ENTRY = 'todo.provider-keys'

export interface StoredKeys {
  [envName: string]: string
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

/** A damaged or foreign keychain entry must not break every provider. */
export function parseKeyStore(raw: string | null): StoredKeys {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: StoredKeys = {}
    for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (isEnvName(name) && typeof value === 'string' && value.length > 0) out[name] = value
    }
    return out
  } catch {
    return {}
  }
}

export function putStoredKey(store: StoredKeys, envName: string, value: string): StoredKeys {
  return { ...store, [envName]: value }
}

export function dropStoredKey(store: StoredKeys, envName: string): StoredKeys {
  const next = { ...store }
  delete next[envName]
  return next
}

export async function readKeychainKeys(app: TinyApp | undefined): Promise<StoredKeys> {
  try {
    if (!app?.secrets?.get) return {}
    return parseKeyStore(await app.secrets.get(SECRET_ENTRY))
  } catch {
    return {}
  }
}

async function writeKeychainKeys(app: TinyApp | undefined, store: StoredKeys): Promise<boolean> {
  try {
    if (!app?.secrets?.set) return false
    return (await app.secrets.set(SECRET_ENTRY, JSON.stringify(store))) !== false
  } catch {
    return false
  }
}

async function readText(path: string): Promise<string | null> {
  try {
    return decode(await tjs.readFile(path))
  } catch {
    return null
  }
}

async function writeText(path: string, text: string, mode = 0o600): Promise<boolean> {
  try {
    // The app data folder is created on first use, not at install time.
    const dir = path.replace(/\/[^/]+$/, '')
    if (dir && dir !== path && !(await exists(dir))) await tjs.makeDir(dir, { recursive: true })
    await tjs.writeFile(path, text, { mode })
    try {
      await tjs.chmod(path, mode)
    } catch {
      // the mode option already covered it
    }
    return true
  } catch {
    return false
  }
}

export interface KeySaveResult {
  ok: boolean
  storage: 'keychain' | 'file'
  /** the `.env` file used when the keychain refused the write */
  path: string | null
  error?: string
}

/**
 * Save one key. The keychain is preferred; the per-app `.env` is the fallback
 * so the app still works on a box without a usable secret store.
 */
export async function saveProviderKey(
  app: TinyApp | undefined,
  dataDir: string,
  envName: string,
  value: string,
): Promise<KeySaveResult> {
  const name = String(envName ?? '').trim()
  const secret = String(value ?? '').trim()
  if (!isEnvName(name)) return { ok: false, storage: 'file', path: null, error: 'INVALID_ENV_NAME' }
  if (!secret || /[\r\n]/.test(secret)) {
    return { ok: false, storage: 'file', path: null, error: 'INVALID_KEY_VALUE' }
  }

  const store = await readKeychainKeys(app)
  if (await writeKeychainKeys(app, putStoredKey(store, name, secret))) {
    // A stale copy in the file would resurface if the keychain entry is later
    // removed, so keep the file clean for keys the keychain now owns.
    const path = `${dataDir}/.env`
    const text = await readText(path)
    if (text !== null) await writeText(path, removeEnvVar(text, name))
    return { ok: true, storage: 'keychain', path: null }
  }

  const path = `${dataDir}/.env`
  const text = (await readText(path)) ?? ''
  if (!(await writeText(path, upsertEnvVar(text, name, secret)))) {
    return { ok: false, storage: 'file', path, error: 'WRITE_FAILED' }
  }
  return { ok: true, storage: 'file', path }
}

export interface KeyClearResult {
  keychain: boolean
  file: boolean
}

/** Remove the key from both layers; missing entries are not an error. */
export async function clearProviderKey(
  app: TinyApp | undefined,
  dataDir: string,
  envName: string,
): Promise<KeyClearResult> {
  const name = String(envName ?? '').trim()
  if (!isEnvName(name)) return { keychain: false, file: false }

  let keychain = false
  const store = await readKeychainKeys(app)
  if (name in store) {
    keychain = await writeKeychainKeys(app, dropStoredKey(store, name))
  }

  let file = false
  const path = `${dataDir}/.env`
  const text = await readText(path)
  if (text !== null && name in parseEnv(text)) {
    file = await writeText(path, removeEnvVar(text, name))
  }
  return { keychain, file }
}

export interface EnvFileReport {
  path: string
  kind: EnvFileKind
  writable: boolean
  exists: boolean
}

export interface EnvStorageReport {
  files: EnvFileReport[]
  /** variable names saved in the OS secret store — never their values */
  keychain: string[]
  /** true when this machine has a usable secret store */
  keychainAvailable: boolean
}

/** What the "Key locations" dialog lists: the same order `loadEnv` reads. */
export async function reportEnvStorage(
  app: TinyApp | undefined,
  input: { data: string; home: string; projectRoot: string | null },
): Promise<EnvStorageReport> {
  const files: EnvFileReport[] = []
  for (const candidate of envFileCandidates(input)) {
    files.push({ ...candidate, exists: await exists(candidate.path) })
  }
  const keychain = await readKeychainKeys(app)
  return {
    files,
    keychain: Object.keys(keychain).sort(),
    keychainAvailable: Boolean(app?.secrets?.get && app?.secrets?.set),
  }
}
