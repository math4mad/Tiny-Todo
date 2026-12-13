import { describe, expect, it } from 'vitest'
import { kanbanColumns } from '../src/store/selectors/views'
import { makeTask } from '../src/lib/tasks'

/**
 * The board's columns.
 *
 * A project's board must not offer Inbox: an Inbox to-do has no project, so the
 * column is always empty there and its `+` created a to-do that vanished from
 * the board it was created on.
 */

const stages = (columns: { stage: string }[]) => columns.map((column) => column.stage)

describe('kanbanColumns', () => {
  const tasks = [
    makeTask({ title: 'inbox one', stage: 'inbox' }),
    makeTask({ title: 'todo one', stage: 'todo', projectId: 'proj_a' }),
    makeTask({ title: 'done one', stage: 'done', status: 'completed' }),
  ]

  it('shows all four columns on the cross-project board', () => {
    const columns = kanbanColumns(tasks, '')
    expect(stages(columns)).toEqual(['inbox', 'todo', 'doing', 'done'])
    expect(columns[0].tasks).toHaveLength(1)
  })

  it('leaves Inbox out of a project board', () => {
    const columns = kanbanColumns(tasks, '', { inbox: false })
    expect(stages(columns)).toEqual(['todo', 'doing', 'done'])
    expect(columns.some((column) => column.stage === 'inbox')).toBe(false)
  })

  it('shows an inbox-staged project to-do as To do instead of hiding it', () => {
    const legacy = makeTask({ title: 'legacy', stage: 'todo', projectId: 'proj_a' })
    // a row an older version (or an agent) saved with both fields set
    const columns = kanbanColumns([{ ...legacy, stage: 'inbox' }], '', { inbox: false })
    expect(columns.find((column) => column.stage === 'todo')?.tasks.map((task) => task.title)).toEqual(['legacy'])
    expect(kanbanColumns([{ ...legacy, stage: 'inbox' }], '')[0].tasks).toHaveLength(1)
  })

  it('keeps the stage filter and the search together', () => {
    const columns = kanbanColumns(tasks, 'todo one', { inbox: false })
    expect(columns.find((column) => column.stage === 'todo')?.tasks).toHaveLength(1)
    expect(columns.find((column) => column.stage === 'done')?.tasks).toHaveLength(0)
  })

  it('sorts each column by order, pinned first', () => {
    const columns = kanbanColumns(
      [
        makeTask({ title: 'second', stage: 'todo', order: 2 }),
        makeTask({ title: 'pinned', stage: 'todo', order: 9, pinned: true }),
        makeTask({ title: 'first', stage: 'todo', order: 1 }),
      ],
      '',
      { inbox: false },
    )
    expect(columns[0].tasks.map((task) => task.title)).toEqual(['pinned', 'first', 'second'])
  })

  it('puts the latest completed to-do on top of Done', () => {
    const columns = kanbanColumns(
      [
        makeTask({
          title: 'older',
          stage: 'done',
          status: 'completed',
          completedAt: '2026-12-01T00:00:00.000Z',
          order: 1,
          pinned: true,
        }),
        makeTask({
          title: 'newer',
          stage: 'done',
          status: 'completed',
          completedAt: '2026-12-10T00:00:00.000Z',
          order: 9,
        }),
      ],
      '',
      { inbox: false },
    )
    expect(columns.find((column) => column.stage === 'done')?.tasks.map((task) => task.title)).toEqual([
      'newer',
      'older',
    ])
  })
})
