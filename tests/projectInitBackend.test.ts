import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'

// Minimal in-memory `tjs` so the writer can be exercised without the runtime:
// the module only uses stat / readDir / makeDir / writeFile / readFile / spawn.
interface Entry {
  dir: boolean
  content: string
}

const files = new Map<string, Entry>()

function seed(path: string, content = '') {
  files.set(path, { dir: false, content })
}
function seedDir(path: string) {
  files.set(path, { dir: true, content: '' })
}

const tjsStub = {
  async stat(path: string) {
    const entry = files.get(path)
    if (!entry) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    return { isDirectory: entry.dir, isFile: !entry.dir, size: entry.content.length }
  },
  async readFile(path: string) {
    const entry = files.get(path)
    if (!entry) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    return new TextEncoder().encode(entry.content)
  },
  async readDir(path: string) {
    const children = [...files.keys()]
      .filter((key) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
      .map((key) => ({
        name: key.slice(path.length + 1),
        isDirectory: files.get(key)?.dir ?? false,
        isFile: !(files.get(key)?.dir ?? false),
        isSymbolicLink: false,
      }))
    return (async function* () {
      for (const child of children) yield child
    })()
  },
  async makeDir(path: string) {
    const parts = path.split('/').filter(Boolean)
    for (let i = 1; i <= parts.length; i++) seedDir(`/${parts.slice(0, i).join('/')}`)
  },
  async writeFile(path: string, content: string) {
    seed(path, String(content))
  },
  spawn: vi.fn(() => ({ wait: async () => ({ exit_status: 0 }), stdout: null, stderr: null })),
}

const library = (projects: { key: string }[] = []) =>
  normalizeLibrary({
    version: 12,
    projects: projects.map((project) => ({ id: `proj_${project.key}`, key: project.key, title: project.key })),
  })

const options = (lib = library()) => ({ home: '/Users/me', library: lib })

async function loadModule() {
  vi.stubGlobal('tjs', tjsStub)
  return await import('../backend/projectInit')
}

describe('runProjectInit', () => {
  beforeEach(() => {
    files.clear()
    seedDir('/')
    seedDir('/Users')
    seedDir('/Users/me')
    seedDir('/Users/me/Programming')
    tjsStub.spawn.mockClear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('creates the whole contract in a fresh folder', async () => {
    const { runProjectInit } = await loadModule()
    const result = await runProjectInit(
      {
        path: '~/Programming/new-app',
        title: 'New App',
        readme: '# New App\n\nhello',
        stack: 'TypeScript + React',
        git: true,
      },
      options(),
    )

    expect(result.ok).toBe(true)
    expect(result.created.sort()).toEqual(
      ['.ProjectTask/project.json', 'README.md', 'AGENTS.MD', 'Stage/init.md', 'Snapshot/.gitkeep'].sort(),
    )
    expect(result.skipped).toEqual([])
    expect(tjsStub.spawn).toHaveBeenCalledWith(['git', 'init', '--quiet'], expect.anything())

    const projectJson = JSON.parse(files.get('/Users/me/Programming/new-app/.ProjectTask/project.json')!.content)
    expect(projectJson).toMatchObject({ key: 'new-app', title: 'New App' })
    expect(files.get('/Users/me/Programming/new-app/README.md')!.content).toContain('hello')
    expect(files.get('/Users/me/Programming/new-app/Stage/init.md')!.content).toContain('TypeScript + React')
    expect(result.prompt).toContain('New App')
  })

  it('never overwrites an existing file', async () => {
    seedDir('/Users/me/Programming/old-app')
    seed('/Users/me/Programming/old-app/README.md', '# mine, keep me')
    const { runProjectInit } = await loadModule()
    const result = await runProjectInit(
      { path: '~/Programming/old-app', title: 'Old App', readme: '# new', stack: '' },
      options(),
    )

    expect(result.ok).toBe(true)
    expect(result.created).not.toContain('README.md')
    expect(result.skipped).toContain('README.md')
    expect(files.get('/Users/me/Programming/old-app/README.md')!.content).toBe('# mine, keep me')
    expect(result.created).toContain('.ProjectTask/project.json')
  })

  it('refuses a folder that is already a project', async () => {
    seedDir('/Users/me/Programming/done')
    seedDir('/Users/me/Programming/done/.ProjectTask')
    seed('/Users/me/Programming/done/.ProjectTask/project.json', '{"key":"done"}')
    const { runProjectInit } = await loadModule()
    const result = await runProjectInit(
      { path: '~/Programming/done', title: 'Done', readme: '', stack: '' },
      options(),
    )
    expect(result.ok).toBe(false)
    expect(result.error).toContain('.ProjectTask')
    expect(files.get('/Users/me/Programming/done/.ProjectTask/project.json')!.content).toBe('{"key":"done"}')
  })

  it('refuses a relative path', async () => {
    const { runProjectInit } = await loadModule()
    const result = await runProjectInit(
      { path: 'tmp/somewhere', title: 'X', readme: '', stack: '' },
      options(),
    )
    expect(result.ok).toBe(false)
    expect(result.error).toContain('绝对路径')
  })

  it('skips git init when the folder already is a repository', async () => {
    seedDir('/Users/me/Programming/repo')
    seedDir('/Users/me/Programming/repo/.git')
    const { runProjectInit } = await loadModule()
    const result = await runProjectInit(
      { path: '~/Programming/repo', title: 'Repo', readme: '', stack: '', git: true },
      options(),
    )
    expect(result.ok).toBe(true)
    expect(result.gitInitialised).toBe(false)
    expect(tjsStub.spawn).not.toHaveBeenCalled()
  })
})

describe('planProjectInit', () => {
  beforeEach(() => {
    files.clear()
    seedDir('/')
    seedDir('/Users')
    seedDir('/Users/me')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('reads the folder and reports the conflicts', async () => {
    seedDir('/Users/me/app')
    seed('/Users/me/app/src', '')
    const { planProjectInit } = await loadModule()
    const plan = await planProjectInit(
      { path: '~/app', title: 'App', readme: '', stack: '' },
      options(library([{ key: 'app' }])),
    )
    expect(plan.path).toBe('/Users/me/app')
    expect(plan.conflicts.map((conflict) => conflict.kind).sort()).toEqual(['folder-not-empty', 'key-taken'])
    expect(plan.canInit).toBe(false)
  })
})
