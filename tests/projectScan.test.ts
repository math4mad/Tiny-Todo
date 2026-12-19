import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  candidateFolders,
  planScan,
  projectsWithoutFile,
  type ScannedFolder,
} from '../src/shared/projectScan'
import type { Library } from '../src/shared/types'

const NOW = '2026-12-10T02:00:00.000Z'

const library = (raw: Record<string, unknown> = {}): Library =>
  normalizeLibrary({
    version: 12,
    tasks: [],
    projects: [],
    areas: [],
    ...raw,
  })

const project = (overrides: Record<string, unknown> = {}) => ({
  id: 'proj_tinytodo',
  key: 'tinytodo',
  title: 'TinyTodo',
  notes: '',
  color: '#6d5efc',
  icon: 'list',
  repo: { kind: 'local', target: '/Users/me/Programming/TinyJS/Tiny-Todo' },
  order: 1,
  createdAt: NOW,
  updatedAt: NOW,
  ...overrides,
})

const folder = (overrides: Partial<ScannedFolder> = {}): ScannedFolder => ({
  path: '/Users/me/Programming/TinyJS/Tiny-Todo',
  key: 'tinytodo',
  file: { key: 'tinytodo', title: 'TinyTodo' },
  hasFile: true,
  hasGit: true,
  ...overrides,
})

describe('planScan', () => {
  it('creates a project for a folder with a file', () => {
    const plan = planScan(library(), [folder({ file: { key: 'new-one', title: 'New One' } })], {
      now: NOW,
      makeId: () => 'proj_new',
    })
    expect(plan.creates).toHaveLength(1)
    expect(plan.creates[0]).toMatchObject({
      id: 'proj_new',
      key: 'new-one',
      title: 'New One',
      repo: { kind: 'local', target: '/Users/me/Programming/TinyJS/Tiny-Todo' },
      createdAt: NOW,
    })
    expect(plan.updates).toHaveLength(0)
  })

  it('ignores folders without a file, even when they carry .git', () => {
    const plan = planScan(library(), [folder({ file: null, hasFile: false })], { now: NOW })
    expect(plan.creates).toHaveLength(0)
    expect(plan.updates).toHaveLength(0)
  })

  it('refreshes a known project when the file says something new', () => {
    const plan = planScan(library({ projects: [project()] }), [
      folder({ file: { key: 'tinytodo', title: 'TinyTodo', color: '#30d158', notes: 'board' } }),
    ], { now: NOW })
    expect(plan.creates).toHaveLength(0)
    expect(plan.updates).toHaveLength(1)
    expect(plan.updates[0]).toMatchObject({
      id: 'proj_tinytodo',
      patch: { color: '#30d158', notes: 'board', updatedAt: NOW },
    })
  })

  it('writes nothing when the file matches the board', () => {
    const plan = planScan(library({ projects: [project()] }), [folder()], { now: NOW })
    expect(plan.creates).toHaveLength(0)
    expect(plan.updates).toHaveLength(0)
  })

  it('matches by folder path, so a renamed key follows the folder', () => {
    const plan = planScan(library({ projects: [project()] }), [
      folder({ file: { key: 'renamed', title: 'Renamed' } }),
    ], { now: NOW })
    expect(plan.updates[0]).toMatchObject({
      id: 'proj_tinytodo',
      patch: { key: 'renamed', title: 'Renamed' },
    })
  })

  it('reports a conflict instead of stealing a key from another folder', () => {
    const plan = planScan(
      library({
        projects: [project({ repo: { kind: 'local', target: '/somewhere/else' } })],
      }),
      [folder()],
      { now: NOW },
    )
    expect(plan.creates).toHaveLength(0)
    expect(plan.updates).toHaveLength(0)
    expect(plan.conflicts).toEqual([
      { path: '/Users/me/Programming/TinyJS/Tiny-Todo', key: 'tinytodo' },
    ])
  })

  it('links the area named in the file', () => {
    const plan = planScan(
      library({
        areas: [{ id: 'area_js', title: 'TinyJS', color: '#8e8e93', order: 0 }],
      }),
      [folder({ file: { key: 'tinytodo', title: 'TinyTodo', area: 'tinyjs' } })],
      { now: NOW },
    )
    expect(plan.creates[0].areaId).toBe('area_js')
  })

  it('re-scanning a file that already names its area is not an update', () => {
    const plan = planScan(
      library({
        areas: [{ id: 'area_js', title: 'TinyJS', color: '#8e8e93', order: 0 }],
        projects: [project({ areaId: 'area_js' })],
      }),
      [folder({ file: { key: 'tinytodo', title: 'TinyTodo', area: 'TinyJS' } })],
      { now: NOW },
    )
    expect(plan.updates).toHaveLength(0)
  })

  it('never resurrects a deleted project', () => {
    const plan = planScan(
      library({ projects: [project({ deletedAt: NOW })] }),
      [folder()],
      { now: NOW, makeId: () => 'proj_fresh' },
    )
    expect(plan.creates.map((item) => item.id)).toEqual(['proj_fresh'])
  })

  it('treats a linked worktree as the main project instead of a conflict', () => {
    const worktree = folder({
      path: '/Users/me/Programming/TinyJS/Tiny-Todo-Agent-self-evolve',
      worktreeOf: '/Users/me/Programming/TinyJS/Tiny-Todo',
      key: 'tinytodo',
      file: { key: 'tinytodo', title: 'TinyTodo' },
    })
    const plan = planScan(library({ projects: [project()] }), [worktree, folder()], {
      now: NOW,
    })
    expect(plan.conflicts).toEqual([])
    expect(plan.creates).toHaveLength(0)
    expect(plan.updates).toHaveLength(0)
  })

  it('lets the main tree win when both trees carry a changed file', () => {
    const worktree = folder({
      path: '/Users/me/Programming/TinyJS/Tiny-Todo-Agent-self-evolve',
      worktreeOf: '/Users/me/Programming/TinyJS/Tiny-Todo',
      key: 'tinytodo',
      file: { key: 'tinytodo', title: 'From Worktree', color: '#30d158' },
    })
    const main = folder({ file: { key: 'tinytodo', title: 'From Main', color: '#30d158' } })
    const plan = planScan(library({ projects: [project()] }), [worktree, main], { now: NOW })
    expect(plan.conflicts).toEqual([])
    expect(plan.updates).toHaveLength(1)
    expect(plan.updates[0].patch.title).toBe('From Main')
  })

  it('maps a worktree-only scan to the main tree target', () => {
    const worktree = folder({
      path: '/Users/me/Programming/TinyJS/Tiny-Todo-Agent-self-evolve',
      worktreeOf: '/Users/me/Programming/TinyJS/Tiny-Todo',
      key: 'tinytodo',
    })
    const plan = planScan(library(), [worktree], { now: NOW, makeId: () => 'proj_new' })
    expect(plan.conflicts).toEqual([])
    expect(plan.creates[0]).toMatchObject({
      key: 'tinytodo',
      repo: { kind: 'local', target: '/Users/me/Programming/TinyJS/Tiny-Todo' },
    })
  })
})

describe('scan helpers', () => {
  it('lists projects whose folder has no file yet', () => {
    const lib = library({ projects: [project()] })
    expect(projectsWithoutFile(lib, [folder({ hasFile: false, file: null })])).toEqual([
      { id: 'proj_tinytodo', key: 'tinytodo', path: '/Users/me/Programming/TinyJS/Tiny-Todo' },
    ])
    expect(projectsWithoutFile(lib, [folder()])).toEqual([])
  })

  it('counts a linked worktree as covering the main tree project file', () => {
    const lib = library({ projects: [project()] })
    const worktree = folder({
      path: '/Users/me/Programming/TinyJS/Tiny-Todo-Agent-self-evolve',
      worktreeOf: '/Users/me/Programming/TinyJS/Tiny-Todo',
    })
    expect(projectsWithoutFile(lib, [worktree])).toEqual([])
  })

  it('lists only git folders as candidates', () => {
    const folders = [
      folder({ path: '/a', hasFile: false, file: null, hasGit: true }),
      folder({ path: '/b', hasFile: false, file: null, hasGit: false }),
      folder({ path: '/c' }),
    ]
    expect(candidateFolders(folders).map((item) => item.path)).toEqual(['/a'])
  })
})
