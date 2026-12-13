import { describe, expect, it } from 'vitest'
import { ALL_TASKS, applyTaskFilter, matchesFilter, type TaskFilter } from '../src/shared/filters'
import { makeChatMessage, makeMemo, makeProject, makeTag, makeTask } from '../src/lib/tasks'
import {
  markdownFileName,
  memoToMarkdown,
  messageToMarkdown,
  taskToMarkdown,
  tasksToMarkdown,
} from '../src/lib/export'

/**
 * P1-5 — filtering and Markdown export.
 *
 * The rules worth pinning down are the ones a reader would notice losing: a
 * filtered list must never include the wrong row, an export must keep notes,
 * ticks and links, and a forward must say where it came from.
 */

const TODAY = '2026-12-13'

const filter = (patch: Partial<TaskFilter>): TaskFilter => ({ ...ALL_TASKS, ...patch })

describe('task filters', () => {
  const open = makeTask({ title: 'open', when: TODAY, tagIds: ['tag_a'] })
  const overdue = makeTask({ title: 'overdue', deadline: '2026-12-10', projectId: 'proj_a' })
  const done = makeTask({ title: 'done', when: '2026-12-19', status: 'completed' })

  it('returns the same array when no narrowing is active', () => {
    const tasks = [open, done]
    expect(applyTaskFilter(tasks, ALL_TASKS)).toBe(tasks)
  })

  it('treats “today” as everything due today or earlier', () => {
    expect(matchesFilter(open, filter({ date: 'today' }), TODAY)).toBe(true)
    expect(matchesFilter(overdue, filter({ date: 'today' }), TODAY)).toBe(true)
    expect(matchesFilter(done, filter({ date: 'today' }), TODAY)).toBe(false)
  })

  it('keeps “next 7 days” forward-looking and “overdue” open-only', () => {
    expect(matchesFilter(done, filter({ date: 'week' }), TODAY)).toBe(true)
    expect(matchesFilter(overdue, filter({ date: 'week' }), TODAY)).toBe(false)
    expect(matchesFilter(overdue, filter({ date: 'overdue' }), TODAY)).toBe(true)
    const completedLate = { ...overdue, status: 'completed' as const }
    expect(matchesFilter(completedLate, filter({ date: 'overdue' }), TODAY)).toBe(false)
  })

  it('narrows by tag and status together', () => {
    const filtered = applyTaskFilter(
      [open, overdue, done],
      filter({ tagId: 'tag_a', status: 'open' }),
    )
    expect(filtered.map((task) => task.title)).toEqual(['open'])
  })
})

describe('markdown export', () => {
  const project = makeProject({ id: 'proj_a', title: 'Alpha', key: 'alpha' })
  const tag = makeTag({ id: 'tag_a', title: 'Feature' })
  const lookup = { projectById: new Map([[project.id, project]]), tagById: new Map([[tag.id, tag]]) }

  it('keeps notes, checklist ticks and the app link in one to-do', () => {
    const task = makeTask({
      id: 'task_a',
      title: 'Ship it',
      projectId: project.id,
      tagIds: [tag.id],
      notes: 'line one\nline two',
      checklist: [
        { id: 'c1', title: 'write tests', done: true },
        { id: 'c2', title: 'review', done: false },
      ],
    })
    const markdown = taskToMarkdown(task, lookup, 'en')
    expect(markdown).toContain('### Ship it')
    expect(markdown).toContain('#Feature')
    expect(markdown).toContain('line one\nline two')
    expect(markdown).toContain('- [x] write tests')
    expect(markdown).toContain('- [ ] review')
    expect(markdown).toContain('tiny-todo://projects/alpha/tasks/task_a')
  })

  it('exports groups with their headings and a total', () => {
    const markdown = tasksToMarkdown(
      [
        { label: 'Today', tasks: [makeTask({ title: 'one' })] },
        { label: 'Completed', tasks: [makeTask({ title: 'two', status: 'completed' })] },
      ],
      { title: 'Today', lang: 'en', now: new Date('2026-12-13T10:00:00') },
    )
    expect(markdown).toContain('# Today')
    expect(markdown).toContain('## Completed')
    expect(markdown).toContain('2 to-dos')
  })

  it('exports a memo body verbatim', () => {
    const memo = makeMemo({ id: 'memo_a', title: 'Finding', body: '## Verdict\n\nUse MCP.' })
    expect(memoToMarkdown(memo, 'en')).toContain('## Verdict\n\nUse MCP.')
  })

  it('names the file by slug and timestamp', () => {
    expect(markdownFileName('Today', new Date('2026-12-13T09:05:00'))).toBe('today-20261213-0905.md')
    expect(markdownFileName('已完成', new Date('2026-12-13T09:05:00'))).toBe('todo-20261213-0905.md')
  })
})

describe('forwarded message', () => {
  it('keeps the source and the links of the original', () => {
    const message = makeChatMessage({
      content: 'See the report [here](https://example.com/report.pdf)',
    })
    const body = messageToMarkdown(
      message,
      {
        projectTitle: 'Alpha',
        taskTitle: 'Ship it',
        sender: 'Agent',
        at: '2026-12-13T02:00:00.000Z',
        link: 'tiny-todo://projects/alpha/tasks/task_a',
      },
      'en',
    )
    expect(body.split('\n')[0]).toContain('Forwarded from')
    expect(body).toContain('Alpha')
    expect(body).toContain('Ship it')
    expect(body).toContain('tiny-todo://projects/alpha/tasks/task_a')
    expect(body).toContain('[here](https://example.com/report.pdf)')
  })
})
