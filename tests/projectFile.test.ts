import { describe, expect, it } from 'vitest'
import {
  keyFromFolder,
  mergeProjectFile,
  parseProjectFile,
  projectFileDiffers,
  projectFileFrom,
  projectPatchFromFile,
  serializeProjectFile,
} from '../src/shared/projectFile'
import type { Project } from '../src/shared/types'

const project = (overrides: Partial<Project> = {}): Project => ({
  id: 'proj_1',
  key: 'tinytodo',
  title: 'TinyTodo',
  notes: 'a board',
  areaId: null,
  color: '#6d5efc',
  icon: 'list',
  repo: { kind: 'local', target: '/Users/me/Programming/Tiny-Todo' },
  order: 3,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  completedAt: null,
  deletedAt: null,
  ...overrides,
})

describe('parseProjectFile', () => {
  it('takes the key from the file, slugged', () => {
    expect(parseProjectFile({ key: 'Tiny Todo' })?.key).toBe('tiny-todo')
  })

  it('falls back to a slugged title when the key is missing', () => {
    expect(parseProjectFile({ title: 'My Project' })?.key).toBe('my-project')
  })

  it('rejects anything without an identity', () => {
    expect(parseProjectFile(null)).toBeNull()
    expect(parseProjectFile('nope')).toBeNull()
    expect(parseProjectFile({})).toBeNull()
    expect(parseProjectFile({ title: '   ' })).toBeNull()
    expect(parseProjectFile([])).toBeNull()
  })

  it('keeps optional fields and drops empty ones', () => {
    const file = parseProjectFile({
      key: 'tinytodo',
      title: ' TinyTodo ',
      notes: '',
      color: '#30d158',
      icon: 7,
      area: 'TinyJS',
      order: 12,
      hidden: true,
      stack: ['typescript', '', 3],
      commands: { dev: ' npm run dev ', build: 5 },
      skills: ['tinyjs'],
    })
    expect(file).toEqual({
      key: 'tinytodo',
      title: 'TinyTodo',
      color: '#30d158',
      area: 'TinyJS',
      order: 12,
      hidden: true,
      stack: ['typescript'],
      commands: { dev: 'npm run dev' },
      skills: ['tinyjs'],
    })
  })
})

describe('serializeProjectFile', () => {
  it('is stable, ordered and newline-terminated', () => {
    const json = serializeProjectFile({ key: 'a', title: 'A', color: '#fff', order: 1 })
    expect(json.endsWith('\n')).toBe(true)
    expect(json.indexOf('"key"')).toBeLessThan(json.indexOf('"title"'))
    expect(json.indexOf('"title"')).toBeLessThan(json.indexOf('"color"'))
    expect(serializeProjectFile({ key: 'a', title: 'A', color: '#fff', order: 1 })).toBe(json)
  })

  it('round-trips through the parser', () => {
    const file = { key: 'tinytodo', title: 'TinyTodo', notes: 'board', stack: ['ts'] }
    expect(parseProjectFile(JSON.parse(serializeProjectFile(file)))).toEqual(file)
  })
})

describe('projectFileFrom', () => {
  it('writes the project back without its machine-local area id', () => {
    const file = projectFileFrom(project({ areaId: 'area_1' }))
    expect(file).toEqual({
      key: 'tinytodo',
      title: 'TinyTodo',
      notes: 'a board',
      color: '#6d5efc',
      icon: 'list',
      order: 3,
    })
    expect(file).not.toHaveProperty('areaId')
  })

  it('falls back to the title, then the id, when the key is empty', () => {
    expect(projectFileFrom(project({ key: '' })).key).toBe('tinytodo')
    expect(projectFileFrom(project({ key: '', title: '' })).key).toBe('proj_1')
  })
})

describe('patch and diff', () => {
  it('always re-links the repo to the folder the file was found in', () => {
    expect(projectPatchFromFile({ key: 'x' }, '/tmp/x').repo).toEqual({
      kind: 'local',
      target: '/tmp/x',
    })
  })

  it('reports no change for an identical project, and a change once a field moves', () => {
    const file = parseProjectFile({ key: 'tinytodo', title: 'TinyTodo', color: '#6d5efc' })!
    expect(projectFileDiffers(project(), file, '/Users/me/Programming/Tiny-Todo')).toBe(false)
    expect(projectFileDiffers(project(), { ...file, color: '#ff453a' }, '/Users/me/Programming/Tiny-Todo')).toBe(true)
    expect(projectFileDiffers(project(), file, '/elsewhere')).toBe(true)
  })
})

describe('mergeProjectFile', () => {
  const handWritten = {
    key: 'tinytodo',
    title: 'TinyTodo',
    area: 'TinyJS',
    stack: ['typescript'],
    commands: { dev: 'npm run dev' },
    skills: ['tinyjs'],
    hidden: true,
  }

  it('keeps the fields the app does not manage', () => {
    const merged = mergeProjectFile(handWritten, { key: 'tinytodo', title: 'Renamed', icon: 'list' })
    expect(merged).toMatchObject({
      key: 'tinytodo',
      title: 'Renamed',
      icon: 'list',
      area: 'TinyJS',
      stack: ['typescript'],
      commands: { dev: 'npm run dev' },
      skills: ['tinyjs'],
      hidden: true,
    })
  })

  it('lets the new value win where both have one', () => {
    const merged = mergeProjectFile(
      { ...handWritten, stack: ['old'] },
      { key: 'tinytodo', stack: ['new'] },
    )
    expect(merged.stack).toEqual(['new'])
  })

  it('is a plain copy when there was no file', () => {
    expect(mergeProjectFile(null, { key: 'x' })).toEqual({ key: 'x' })
  })
})

describe('keyFromFolder', () => {
  it('slugifies the folder name', () => {
    expect(keyFromFolder('Tiny-Todo')).toBe('tiny-todo')
    expect(keyFromFolder('My Project')).toBe('my-project')
  })
})
