import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import { LIBRARY_VERSION } from '../src/shared/types'
import { diffDeletions } from '../backend/audit'

/**
 * P0-3 — 删除事件的推断。
 *
 * UI、MCP 与对端同步最后都落到“比较一次写入前后的 library”，所以这层
 * 纯函数测清楚，三种入口的审计行为就一致了。
 */
interface RawTask {
  id: string
  title: string
  status?: string
  notes?: string
  projectId?: string
  deletedAt?: string
}

function libraryWith(tasks: RawTask[] = [{ id: 't1', title: 'P0-3 审计', notes: 'SECRET NOTES' }]) {
  return normalizeLibrary({
    version: LIBRARY_VERSION,
    projects: [{ id: 'p1', title: 'Tiny-Todo' }],
    areas: [{ id: 'area1', title: 'Work' }],
    tags: [{ id: 'tag1', title: 'P0' }],
    proposals: [{ id: 'proposal_1', projectId: 'p1', title: 'TaroBird', status: 'active' }],
    memos: [{ id: 'memo1', taskId: 't1', title: 'Notes', body: 'SECRET BODY' }],
    tasks,
  })
}

const DELETED_AT = '2026-12-13T06:00:00.000Z'

function tombstone<T extends { id: string; deletedAt?: string | null }>(
  rows: T[],
  ids: string[],
): T[] {
  return rows.map((row) => (ids.includes(row.id) ? { ...row, deletedAt: DELETED_AT } : row))
}

describe('audit deletions', () => {
  it('records one event per deleted entity and names its source', () => {
    const before = libraryWith()
    const after = {
      ...before,
      tasks: tombstone(before.tasks, ['t1']),
      projects: tombstone(before.projects, ['p1']),
      areas: tombstone(before.areas, ['area1']),
      tags: tombstone(before.tags, ['tag1']),
      proposals: tombstone(before.proposals, ['proposal_1']),
      memos: tombstone(before.memos, ['memo1']),
    }

    const events = diffDeletions(before, after, 'mcp')

    expect(events.map((event) => [event.action, event.target, event.source, event.result])).toEqual([
      ['task.delete', 't1', 'mcp', 'ok'],
      ['project.delete', 'p1', 'mcp', 'ok'],
      ['area.delete', 'area1', 'mcp', 'ok'],
      ['tag.delete', 'tag1', 'mcp', 'ok'],
      ['proposal.delete', 'proposal_1', 'mcp', 'ok'],
      ['memo.delete', 'memo1', 'mcp', 'ok'],
    ])
    expect(events.find((event) => event.action === 'task.delete')?.detail).toBe('P0-3 审计')
  })

  it('ignores edits, completions and rows that were already deleted', () => {
    const before = libraryWith([
      { id: 't1', title: 'Renamed later', status: 'open' },
      { id: 't2', title: 'Already gone', deletedAt: DELETED_AT },
    ])
    const after = {
      ...before,
      tasks: [
        { ...before.tasks[0], title: 'Renamed now', status: 'completed' },
        before.tasks[1],
      ],
    }

    expect(diffDeletions(before, after, 'ui')).toEqual([])
  })

  it('keeps notes and memo bodies out of the audit row', () => {
    const before = libraryWith()
    const after = {
      ...before,
      tasks: tombstone(before.tasks, ['t1']),
      memos: tombstone(before.memos, ['memo1']),
    }

    const serialized = JSON.stringify(diffDeletions(before, after, 'ui'))
    expect(serialized).toContain('P0-3 审计')
    expect(serialized).not.toContain('SECRET NOTES')
    expect(serialized).not.toContain('SECRET BODY')
  })

  it('collapses a batch of completed deletes into one archive.clear row', () => {
    const before = libraryWith([
      { id: 't1', title: 'one', status: 'completed' },
      { id: 't2', title: 'two', status: 'completed' },
      { id: 't3', title: 'three', status: 'completed' },
    ])
    const after = { ...before, tasks: tombstone(before.tasks, ['t1', 't2', 't3']) }

    const events = diffDeletions(before, after, 'ui')
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      action: 'archive.clear',
      source: 'ui',
      target: 'logbook',
      detail: '3 completed to-dos',
      result: 'ok',
    })
  })

  it('stays itemized when the batch mixes open and completed cards', () => {
    const before = libraryWith([
      { id: 't1', title: 'one', status: 'completed' },
      { id: 't2', title: 'two', status: 'completed' },
      { id: 't3', title: 'still open', status: 'open' },
    ])
    const after = { ...before, tasks: tombstone(before.tasks, ['t1', 't2', 't3']) }

    const events = diffDeletions(before, after, 'ui')
    expect(events.map((event) => event.action)).toEqual([
      'task.delete',
      'task.delete',
      'task.delete',
    ])
  })
})
