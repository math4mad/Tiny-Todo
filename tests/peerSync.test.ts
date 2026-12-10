import { describe, expect, it } from 'vitest'
import { clampIntervalMinutes, describeMerge, hasPendingChange, syncEndpoint } from '../src/shared/peerSync'
import { normalizeLibrary } from '../src/shared/library'
import type { Library } from '../src/shared/types'

const task = (id: string, updatedAt: string, title = id) => ({
  id,
  title,
  notes: '',
  status: 'open',
  stage: 'inbox',
  projectId: null,
  tagIds: [],
  when: null,
  deadline: null,
  priority: 0,
  checklist: [],
  repeat: null,
  order: 0,
  commit: '',
  machine: '',
  model: '',
  createdAt: updatedAt,
  updatedAt,
  completedAt: null,
  deletedAt: null,
})

const library = (tasks: unknown[] = []): Library =>
  normalizeLibrary({ version: 12, tasks, projects: [], areas: [], tags: [] })

describe('syncEndpoint', () => {
  it('accepts a bare host:port', () => {
    expect(syncEndpoint('http://mini.local:7318')).toBe('http://mini.local:7318/sync/library')
  })

  it('accepts a trailing slash', () => {
    expect(syncEndpoint('http://mini.local:7318/')).toBe('http://mini.local:7318/sync/library')
  })

  it('accepts the MCP URL the app hands out', () => {
    expect(syncEndpoint('http://mini.local:7318/mcp')).toBe('http://mini.local:7318/sync/library')
  })

  it('trims whitespace around a pasted URL', () => {
    expect(syncEndpoint('  http://100.64.0.2:7318  ')).toBe('http://100.64.0.2:7318/sync/library')
  })
})

describe('clampIntervalMinutes', () => {
  it('keeps a sane number as-is, rounded', () => {
    expect(clampIntervalMinutes(15)).toBe(15)
    expect(clampIntervalMinutes('7')).toBe(7)
    expect(clampIntervalMinutes(6.4)).toBe(6)
  })

  it('clamps out-of-range and junk input', () => {
    expect(clampIntervalMinutes(0)).toBe(1)
    expect(clampIntervalMinutes(1000)).toBe(180)
    expect(clampIntervalMinutes(-5)).toBe(1)
    expect(clampIntervalMinutes(null)).toBe(15)
    expect(clampIntervalMinutes('nope')).toBe(15)
  })
})

describe('hasPendingChange', () => {
  it('is true before the first sync', () => {
    expect(hasPendingChange(library(), null)).toBe(true)
  })

  it('is false when nothing was edited since the last sync', () => {
    const lib = library([task('t1', '2026-12-10T01:00:00.000Z')])
    expect(hasPendingChange(lib, '2026-12-10T02:00:00.000Z')).toBe(false)
  })

  it('is true once something is newer than the last sync', () => {
    const lib = library([task('t1', '2026-12-10T03:00:00.000Z')])
    expect(hasPendingChange(lib, '2026-12-10T02:00:00.000Z')).toBe(true)
  })
})

describe('describeMerge', () => {
  it('reports additions and updates per entity kind', () => {
    const before = library([task('t1', '2026-12-10T01:00:00.000Z', 'old')])
    const after = library([
      task('t1', '2026-12-10T02:00:00.000Z', 'new'),
      task('t2', '2026-12-10T02:00:00.000Z'),
    ])
    expect(describeMerge(before, after)).toBe('tasks: +1 ~1')
  })

  it('says so when nothing moved', () => {
    const lib = library([task('t1', '2026-12-10T01:00:00.000Z')])
    expect(describeMerge(lib, lib)).toBe('already in sync')
  })
})
