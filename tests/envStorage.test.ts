import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  envFileCandidates,
  parseEnv,
  removeEnvVar,
  upsertEnvVar,
} from '../backend/envFiles'
import { loadEnv } from '../backend/env'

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

/* ------------------------------------------------------------------- tjs */

type TjsStub = {
  cwd: string
  env: Record<string, string>
  files: Map<string, string>
  stat: (path: string) => Promise<unknown>
  readFile: (path: string) => Promise<Uint8Array>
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
  }
  vi.stubGlobal('tjs', stub)
  return stub
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('loadEnv', () => {
  it('files beat the process environment and the user config beats app data', async () => {
    stubTjs({
      cwd: '/',
      files: {
        '/data/.env': 'FROM_FILE=file\nOVERRIDDEN_BY_CONFIG=data\n',
        '/home/.config/todo/env': 'OVERRIDDEN_BY_CONFIG=config\n',
      },
      env: { FROM_PROCESS: 'process', FROM_FILE: 'process-loses' },
    })
    const loaded = await loadEnv('/data', '/home')

    expect(loaded.values.FROM_FILE).toBe('file')
    expect(loaded.values.OVERRIDDEN_BY_CONFIG).toBe('config')
    expect(loaded.values.FROM_PROCESS).toBe('process')
    expect(loaded.sources).toEqual(['/data/.env', '/home/.config/todo/env'])
  })

  it('reads the repo .env only when the cwd is the project root', async () => {
    stubTjs({ cwd: '/repo', files: { '/repo/.env': 'REPO_KEY=repo\n' } })
    const loaded = await loadEnv('/data', '/home')
    expect(loaded.values.REPO_KEY).toBe('repo')
    expect(loaded.sources).toEqual(['/repo/.env'])
  })

  it('packaged app: cwd / never supplies a repo key', async () => {
    stubTjs({ cwd: '/', files: { '/.env': 'ROOT_KEY=root\n' } })
    const loaded = await loadEnv('/data', '/home')
    expect(loaded.values.ROOT_KEY).toBeUndefined()
    expect(loaded.sources).toEqual([])
  })
})
