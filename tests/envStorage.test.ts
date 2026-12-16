import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  envFileCandidates,
  parseEnv,
  removeEnvVar,
  upsertEnvVar,
} from '../backend/envFiles'
import {
  clearProviderKey,
  dropStoredKey,
  parseKeyStore,
  putStoredKey,
  reportEnvStorage,
  saveProviderKey,
} from '../backend/providerKeys'
import { loadEnv, providerStatuses } from '../backend/agents'

/* ------------------------------------------------------------------ files */

describe('envFileCandidates', () => {
  it('packaged app: no project file, app data then the user config', () => {
    const files = envFileCandidates({ data: '/d', home: '/h', projectRoot: null })
    expect(files.map((file) => file.path)).toEqual([
      '/d/.env',
      '/h/.config/todo/.env',
      '/h/.config/todo/env',
    ])
    expect(files.find((file) => file.path === '/d/.env')?.writable).toBe(true)
    expect(files.every((file) => file.kind !== 'project')).toBe(true)
  })

  it('dev: the repo .env comes first, so the user config still wins', () => {
    const files = envFileCandidates({ data: '/d', home: '/h', projectRoot: '/repo' })
    expect(files[0]).toEqual({ path: '/repo/.env', kind: 'project', writable: false })
    expect(files).toHaveLength(4)
  })
})

describe('parseEnv', () => {
  it('reads plain, exported and quoted values and skips comments', () => {
    const env = parseEnv(
      [
        '# comment',
        'PLAIN=one',
        'export EXPORTED=two',
        'QUOTED="three four"',
        "SINGLE='five'",
        'EMPTY=',
        'not a line',
        '1BAD=nope',
      ].join('\n'),
    )
    expect(env).toEqual({
      PLAIN: 'one',
      EXPORTED: 'two',
      QUOTED: 'three four',
      SINGLE: 'five',
      EMPTY: '',
    })
  })
})

describe('upsertEnvVar', () => {
  it('replaces in place and keeps comments and order', () => {
    const text = '# keys\nA=1\nB=2\n'
    const next = upsertEnvVar(text, 'B', '3')
    expect(next).toBe('# keys\nA=1\nB=3\n')
  })

  it('appends a missing key and collapses duplicates', () => {
    expect(upsertEnvVar('A=1\n', 'B', '2')).toBe('A=1\nB=2\n')
    expect(upsertEnvVar('A=1\nA=2\n', 'A', '3')).toBe('A=3\n')
  })

  it('quotes values a shell would split', () => {
    expect(upsertEnvVar('', 'KEY', 'a b#c')).toBe('KEY="a b#c"\n')
  })
})

describe('removeEnvVar', () => {
  it('drops every line for the key and nothing else', () => {
    const text = '# keep\nA=1\nB=2\nA=3\n'
    expect(removeEnvVar(text, 'A')).toBe('# keep\nB=2\n')
    expect(removeEnvVar('A=1\n', 'OTHER')).toBe('A=1\n')
  })
})

/* ---------------------------------------------------------------- keychain */

describe('key store helpers', () => {
  it('ignores junk entries without losing the good ones', () => {
    const store = parseKeyStore(
      JSON.stringify({ OPENAI_API_KEY: 'sk-1', 'bad name': 'x', EMPTY: '', N: 3 }),
    )
    expect(store).toEqual({ OPENAI_API_KEY: 'sk-1' })
    expect(parseKeyStore('not json')).toEqual({})
    expect(parseKeyStore(null)).toEqual({})
  })

  it('puts and drops by name', () => {
    const one = putStoredKey({}, 'A', '1')
    expect(one).toEqual({ A: '1' })
    expect(dropStoredKey(one, 'A')).toEqual({})
    expect(dropStoredKey(one, 'missing')).toEqual({ A: '1' })
  })
})

/* ------------------------------------------------------------------- tjs */

type TjsStub = {
  cwd: string
  env: Record<string, string>
  files: Map<string, string>
  stat: (path: string) => Promise<unknown>
  readFile: (path: string) => Promise<Uint8Array>
  writeFile: (path: string, data: string | Uint8Array, options?: { mode?: number }) => Promise<void>
  chmod: (path: string, mode: number) => Promise<void>
  makeDir: (path: string, options?: { recursive?: boolean }) => Promise<void>
}

function stubTjs(input: { cwd?: string; files?: Record<string, string>; env?: Record<string, string> }) {
  const files = new Map(Object.entries(input.files ?? {}))
  const stub: TjsStub = {
    cwd: input.cwd ?? '/',
    env: input.env ?? {},
    files,
    stat: async (path) => {
      if (files.has(path) || path.endsWith('tinyjs.json')) return { size: 1 }
      throw new Error(`ENOENT ${path}`)
    },
    readFile: async (path) => {
      const text = files.get(path)
      if (text === undefined) throw new Error(`ENOENT ${path}`)
      return new TextEncoder().encode(text)
    },
    writeFile: async (path, data) => {
      files.set(path, typeof data === 'string' ? data : new TextDecoder().decode(data))
    },
    chmod: async () => undefined,
    makeDir: async (path) => {
      if (files.has(path)) throw new Error(`EEXIST ${path}`)
      files.set(path, '')
    },
  }
  vi.stubGlobal('tjs', stub)
  return stub
}

function fakeApp(initial: Record<string, string> = {}) {
  let stored: string | null = Object.keys(initial).length > 0 ? JSON.stringify(initial) : null
  return {
    secrets: {
      get: async (key: string) => (key === 'todo.provider-keys' ? stored : null),
      set: async (key: string, value: string) => {
        if (key !== 'todo.provider-keys') return false
        stored = value
        return true
      },
      delete: async () => true,
    },
  }
}

/** The fake app is structural; `never` keeps the backend's ambient types out of tests. */
const appArg = (app: unknown) => app as never

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('loadEnv', () => {
  it('keychain beats files, files beat the process environment', async () => {
    stubTjs({
      cwd: '/',
      files: {
        '/data/.env': 'FROM_FILE=file\nOVERRIDDEN_BY_CONFIG=data\n',
        '/home/.config/todo/env': 'OVERRIDDEN_BY_CONFIG=config\n',
      },
      env: { FROM_PROCESS: 'process', FROM_FILE: 'process-loses' },
    })
    const app = fakeApp({ FROM_KEYCHAIN: 'keychain', FROM_FILE: 'keychain-wins' })
    const loaded = await loadEnv('/data', '/home', appArg(app))

    expect(loaded.values.FROM_KEYCHAIN).toBe('keychain')
    expect(loaded.values.FROM_FILE).toBe('keychain-wins')
    expect(loaded.origins.FROM_FILE).toEqual({ kind: 'keychain', path: null })
    expect(loaded.values.OVERRIDDEN_BY_CONFIG).toBe('config')
    expect(loaded.origins.OVERRIDDEN_BY_CONFIG).toEqual({
      kind: 'file',
      path: '/home/.config/todo/env',
    })
    expect(loaded.values.FROM_PROCESS).toBe('process')
    expect(loaded.origins.FROM_PROCESS).toEqual({ kind: 'process', path: null })
    expect(loaded.sources).toEqual(['/data/.env', '/home/.config/todo/env'])
  })

  it('reads the repo .env only when the cwd is the project root', async () => {
    stubTjs({ cwd: '/repo', files: { '/repo/.env': 'REPO_KEY=repo\n' } })
    const loaded = await loadEnv('/data', '/home')
    expect(loaded.values.REPO_KEY).toBe('repo')
    expect(loaded.origins.REPO_KEY).toEqual({ kind: 'file', path: '/repo/.env' })
  })

  it('packaged app: cwd / never supplies a repo key', async () => {
    stubTjs({ cwd: '/', files: { '/.env': 'ROOT_KEY=root\n' } })
    const loaded = await loadEnv('/data', '/home')
    expect(loaded.values.ROOT_KEY).toBeUndefined()
  })
})

describe('providerStatuses', () => {
  const provider = {
    id: 'deepseek',
    name: 'DeepSeek',
    kind: 'openai-compatible' as const,
    baseURL: 'https://api.deepseek.com/v1',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
    apiKeyRequired: true,
    builtin: false,
    order: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
  }

  it('reports the keychain as the source and marks the key managed', async () => {
    stubTjs({ cwd: '/' })
    const status = await providerStatuses([provider], '/data', '/home', appArg(fakeApp({ DEEPSEEK_API_KEY: 'sk' })))
    expect(status[0]).toMatchObject({
      present: true,
      matchedEnv: 'DEEPSEEK_API_KEY',
      source: null,
      sourceKind: 'keychain',
      managed: true,
    })
  })

  it('reports the file it actually came from, and only owns app-data files', async () => {
    stubTjs({ cwd: '/repo', files: { '/repo/.env': 'DEEPSEEK_API_KEY=sk\n' } })
    const status = await providerStatuses([provider], '/data', '/home')
    expect(status[0]).toMatchObject({
      source: '/repo/.env',
      sourceKind: 'file',
      managed: false,
    })
  })
})

describe('saveProviderKey', () => {
  it('writes to the keychain when it is available and keeps the file clean', async () => {
    const tjs = stubTjs({ cwd: '/', files: { '/data/.env': 'DEEPSEEK_API_KEY=old\nOTHER=1\n' } })
    const app = fakeApp()
    const result = await saveProviderKey(appArg(app), '/data', 'DEEPSEEK_API_KEY', ' sk-new ')

    expect(result).toEqual({ ok: true, storage: 'keychain', path: null })
    expect(JSON.parse((await app.secrets.get('todo.provider-keys')) ?? '{}')).toEqual({
      DEEPSEEK_API_KEY: 'sk-new',
    })
    expect(tjs.files.get('/data/.env')).toBe('OTHER=1\n')
  })

  it('falls back to the app data .env when the keychain refuses', async () => {
    const tjs = stubTjs({ cwd: '/' })
    const result = await saveProviderKey(undefined, '/data', 'OPENAI_API_KEY', 'sk-file')

    expect(result).toEqual({ ok: true, storage: 'file', path: '/data/.env' })
    expect(tjs.files.get('/data/.env')).toBe('OPENAI_API_KEY=sk-file\n')
  })

  it('rejects an invalid name or an empty value', async () => {
    stubTjs({ cwd: '/' })
    expect(await saveProviderKey(undefined, '/data', 'bad name', 'x')).toMatchObject({
      ok: false,
      error: 'INVALID_ENV_NAME',
    })
    expect(await saveProviderKey(undefined, '/data', 'GOOD_NAME', '  ')).toMatchObject({
      ok: false,
      error: 'INVALID_KEY_VALUE',
    })
  })
})

describe('clearProviderKey', () => {
  it('removes the key from the keychain and the app data file', async () => {
    const tjs = stubTjs({ cwd: '/', files: { '/data/.env': 'A=1\nB=2\n' } })
    const app = fakeApp({ A: 'keychain' })
    const result = await clearProviderKey(appArg(app), '/data', 'A')

    expect(result).toEqual({ keychain: true, file: true })
    expect(JSON.parse((await app.secrets.get('todo.provider-keys')) ?? '{}')).toEqual({})
    expect(tjs.files.get('/data/.env')).toBe('B=2\n')
  })

  it('does nothing for an unknown name', async () => {
    stubTjs({ cwd: '/' })
    expect(await clearProviderKey(undefined, '/data', 'unknown')).toEqual({
      keychain: false,
      file: false,
    })
  })
})

describe('reportEnvStorage', () => {
  it('lists every candidate with its existence flag, names only for the keychain', async () => {
    stubTjs({ cwd: '/', files: { '/data/.env': 'A=1\n' } })
    const report = await reportEnvStorage(appArg(fakeApp({ B: 'secret-value' })), {
      data: '/data',
      home: '/home',
      projectRoot: null,
    })

    expect(report.files.map((file) => [file.path, file.exists])).toEqual([
      ['/data/.env', true],
      ['/home/.config/todo/.env', false],
      ['/home/.config/todo/env', false],
    ])
    expect(report.keychain).toEqual(['B'])
    expect(JSON.stringify(report)).not.toContain('secret-value')
    expect(report.keychainAvailable).toBe(true)
  })
})
