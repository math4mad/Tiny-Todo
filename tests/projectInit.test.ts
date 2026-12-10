import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  basename,
  buildPlan,
  initFiles,
  initPrompt,
  type InitConflict,
} from '../src/shared/projectInit'

const library = (projects: string[] = []) =>
  normalizeLibrary({
    version: 12,
    projects: projects.map((key) => ({ id: `proj_${key}`, key, title: key })),
  })

const plan = (overrides: {
  path?: string
  title?: string
  key?: string
  existing?: string[]
  folderExists?: boolean
  isDir?: boolean
  isGitRepo?: boolean
  keys?: string[]
  stack?: string
} = {}) =>
  buildPlan(
    {
      path: overrides.path ?? '/Users/me/Programming/my-app',
      title: overrides.title ?? 'My App',
      key: overrides.key ?? '',
      readme: '',
      stack: overrides.stack ?? '',
    },
    {
      dir: overrides.path ?? '/Users/me/Programming/my-app',
      existing: overrides.existing ?? [],
      folderExists: overrides.folderExists ?? true,
      isDir: overrides.isDir ?? true,
      isGitRepo: overrides.isGitRepo ?? false,
      library: library(overrides.keys ?? []),
    },
  )

const kinds = (conflicts: InitConflict[]) => conflicts.map((conflict) => conflict.kind)
const blocking = (conflicts: InitConflict[]) => conflicts.filter((c) => c.severity === 'block')

describe('buildPlan', () => {
  it('plans the for-agents.md structure and blocks nothing on an empty folder', () => {
    const result = plan()
    expect(result.key).toBe('my-app')
    expect(result.files.map((file) => file.rel)).toEqual([
      '.ProjectTask/project.json',
      'README.md',
      'AGENTS.MD',
      'Stage/init.md',
      'Snapshot/.gitkeep',
    ])
    expect(kinds(result.conflicts)).toEqual([])
    expect(result.canInit).toBe(true)
  })

  it('warns when the folder does not exist yet', () => {
    const result = plan({ folderExists: false })
    expect(kinds(result.conflicts)).toEqual(['folder-missing'])
    expect(result.canInit).toBe(true)
  })

  it('blocks a path that is a file', () => {
    const result = plan({ isDir: false })
    expect(blocking(result.conflicts).map((c) => c.kind)).toEqual(['not-a-folder'])
    expect(result.canInit).toBe(false)
  })

  it('blocks a folder that is already a project', () => {
    const result = plan({ existing: ['.ProjectTask', 'README.md'] })
    expect(blocking(result.conflicts).map((c) => c.kind)).toEqual(['already-initialised'])
    expect(result.canInit).toBe(false)
  })

  it('warns (but continues) for a non-empty folder, ignoring .DS_Store', () => {
    expect(kinds(plan({ existing: ['src', '.DS_Store'] }).conflicts)).toEqual(['folder-not-empty'])
    expect(kinds(plan({ existing: ['.DS_Store'] }).conflicts)).toEqual([])
  })

  it('blocks a relative path (it would land in the app cwd)', () => {
    const result = plan({ path: 'tmp/proj' })
    expect(blocking(result.conflicts).map((c) => c.kind)).toContain('relative-path')
    expect(result.canInit).toBe(false)
  })

  it('accepts ~/… as absolute', () => {
    const result = plan({ path: '~/Programming/my-app' })
    expect(kinds(result.conflicts)).not.toContain('relative-path')
  })

  it('blocks a key another project already owns', () => {
    const result = plan({ keys: ['my-app'] })
    expect(blocking(result.conflicts).map((c) => c.kind)).toEqual(['key-taken'])
    expect(result.canInit).toBe(false)
  })

  it('derives the key from the title, then the folder name', () => {
    expect(plan({ title: 'Cool Thing' }).key).toBe('cool-thing')
    expect(plan({ title: '   ', path: '/tmp/Folder-Name' }).key).toBe('folder-name')
  })

  it('prefers an explicit key', () => {
    expect(plan({ key: 'custom-key', keys: ['my-app'] }).key).toBe('custom-key')
  })
})

describe('initFiles', () => {
  it('writes a project.json, the README (or its template) and stage zero', () => {
    const result = plan({ stack: 'TypeScript + React' })
    const files = initFiles(
      { path: result.path, title: result.title, readme: '', stack: 'TypeScript + React' },
      result,
    )
    const byRel = new Map(files.map((file) => [file.rel, file.content]))
    expect(JSON.parse(byRel.get('.ProjectTask/project.json') as string)).toMatchObject({
      key: 'my-app',
      title: 'My App',
      notes: 'TypeScript + React',
    })
    expect(byRel.get('README.md')).toContain('# My App')
    expect(byRel.get('Stage/init.md')).toContain('TypeScript + React')
    expect(byRel.get('AGENTS.MD')).toContain('Stage/init.md')
  })

  it('uses the README the user typed', () => {
    const result = plan()
    const files = initFiles({ path: result.path, title: result.title, readme: '# Mine\n\nhello', stack: '' }, result)
    expect(files.find((file) => file.rel === 'README.md')?.content).toBe('# Mine\n\nhello\n')
  })
})

describe('initPrompt', () => {
  it('tells the seat what exists, what the stack is, and what to do next', () => {
    const prompt = initPrompt({
      path: '/Users/me/Programming/my-app',
      title: 'My App',
      key: 'my-app',
      stack: 'TypeScript + React',
      isGitRepo: false,
    })
    expect(prompt).toContain('「My App」')
    expect(prompt).toContain('git init')
    expect(prompt).toContain('TypeScript + React')
    expect(prompt).toContain('Stage1.md')
    expect(prompt).toContain('docs/for-agents.md')
  })

  it('skips the git step when the folder already is a repository', () => {
    expect(
      initPrompt({ path: '/p', title: 'T', key: 't', stack: '', isGitRepo: true }),
    ).toContain('已是 git 仓库')
  })
})

describe('basename', () => {
  it('takes the last path segment', () => {
    expect(basename('/Users/me/Programming/my-app')).toBe('my-app')
    expect(basename('/Users/me/Programming/my-app/')).toBe('my-app')
  })
})
