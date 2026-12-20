import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  researchTagIds,
  groupResearch,
  followUpDraft,
  followUpForMemo,
} from '../src/shared/research'
import { isResearchTag } from '../src/shared/tags'
import type { Library, Memo, Task } from '../src/shared/types'
import { matchResearchDoc, type ProjectDoc } from '../src/shared/docs'

describe('Research report matching', () => {
  const report = (name: string): ProjectDoc => ({
    name,
    rel: `Research/${name}`,
    heading: name.replace(/\.md$/, ''),
    text: '',
    truncated: false,
    bytes: 10,
    mtime: 1,
  })

  it('matches bare names and Research/ paths case-insensitively', () => {
    const files = [report('Tiny-Todo核心边界与插件机制调研报告.md'), report('Other.md')]
    expect(matchResearchDoc(files, 'Tiny-Todo核心边界与插件机制调研报告.md')?.rel).toBe(
      'Research/Tiny-Todo核心边界与插件机制调研报告.md',
    )
    expect(matchResearchDoc(files, 'Research/other.md')?.name).toBe('Other.md')
    expect(matchResearchDoc(files, 'Missing.md')).toBeNull()
    expect(matchResearchDoc(files, '')).toBeNull()
  })
})

const researchTag = { id: 'tag_research', title: '💻 Research', preset: 'research', order: 0 }
const featureTag = { id: 'tag_feature', title: '✨ Feature', preset: 'feature', order: 1 }

const task = (overrides: Partial<Task> = {}): Task =>
  normalizeLibrary({
    version: 12,
    tasks: [
      {
        id: 'task_r',
        title: '调研 git worktree',
        projectId: 'proj_1',
        tagIds: ['tag_research'],
        ...overrides,
      },
    ],
  }).tasks[0]

const memo = (overrides: Partial<Memo> = {}): Memo =>
  normalizeLibrary({
    version: 12,
    memos: [{ id: 'memo_1', taskId: 'task_r', title: '结论', body: '# 可行\n先做只读', ...overrides }],
  }).memos[0]

const library = (raw: Record<string, unknown>): Library =>
  normalizeLibrary({ version: 12, tasks: [], tags: [researchTag, featureTag], ...raw })

const emptyLibrary = (raw: Record<string, unknown> = {}): Library =>
  normalizeLibrary({ version: 12, ...raw })

describe('isResearchTag', () => {
  it('accepts the preset', () => {
    expect(isResearchTag({ ...researchTag, deletedAt: null } as never)).toBe(true)
  })

  it('accepts a hand-made tag with the same name, in either language', () => {
    expect(isResearchTag({ id: 't', title: 'Research', preset: null, deletedAt: null } as never)).toBe(true)
    expect(isResearchTag({ id: 't', title: '调研', preset: null, deletedAt: null } as never)).toBe(true)
    expect(isResearchTag({ id: 't', title: '🔬 Research', preset: null, deletedAt: null } as never)).toBe(true)
  })

  it('rejects other tags and deleted ones', () => {
    expect(isResearchTag({ id: 't', title: 'Docs', preset: 'docs', deletedAt: null } as never)).toBe(false)
    expect(isResearchTag({ ...researchTag, deletedAt: '2026-01-01T00:00:00.000Z' } as never)).toBe(false)
  })
})

describe('researchTagIds', () => {
  it('finds the preset tag', () => {
    expect([...researchTagIds(library({}))]).toEqual(['tag_research'])
  })

  it('is empty when the library has no research tag at all', () => {
    expect([...researchTagIds(emptyLibrary())]).toEqual([])
  })
})

describe('groupResearch', () => {
  it('splits open research from finished research', () => {
    const lib = library({
      tasks: [
        { id: 'open', title: '还在查', projectId: 'proj_1', tagIds: ['tag_research'] },
        {
          id: 'done',
          title: '查完了',
          projectId: 'proj_1',
          tagIds: ['tag_research'],
          status: 'completed',
          completedAt: '2026-12-10T00:00:00.000Z',
        },
        { id: 'build', title: '写代码', projectId: 'proj_1', tagIds: ['tag_feature'] },
      ],
    })
    const groups = groupResearch(lib, 'proj_1')
    expect(groups.open.map((item) => item.task.id)).toEqual(['open'])
    expect(groups.done.map((item) => item.task.id)).toEqual(['done'])
  })

  it('scopes to one project, and to everything when the id is null', () => {
    const lib = library({
      tasks: [
        { id: 'a', title: 'a', projectId: 'proj_1', tagIds: ['tag_research'] },
        { id: 'b', title: 'b', projectId: 'proj_2', tagIds: ['tag_research'] },
      ],
    })
    expect(groupResearch(lib, 'proj_1').open.map((item) => item.task.id)).toEqual(['a'])
    expect(groupResearch(lib, null).open.map((item) => item.task.id)).toEqual(['a', 'b'])
  })

  it('attaches memos, pinned first then newest', () => {
    const lib = library({
      tasks: [{ id: 'task_r', title: '调研', projectId: 'proj_1', tagIds: ['tag_research'] }],
      memos: [
        { id: 'm1', taskId: 'task_r', title: 'older', updatedAt: '2026-12-01T00:00:00.000Z' },
        {
          id: 'm2',
          taskId: 'task_r',
          title: 'pinned',
          pinned: true,
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
        { id: 'm3', taskId: 'task_r', title: 'newest', updatedAt: '2026-12-09T00:00:00.000Z' },
        { id: 'gone', taskId: 'task_r', title: 'deleted', deletedAt: '2026-12-09T00:00:00.000Z' },
      ],
    })
    const [item] = groupResearch(lib, 'proj_1').open
    expect(item.memos.map((entry) => entry.title)).toEqual(['pinned', 'newest', 'older'])
  })

  it('links follow-ups back to the research they came from', () => {
    const lib = library({
      tasks: [
        { id: 'task_r', title: '调研', projectId: 'proj_1', tagIds: ['tag_research'] },
        {
          id: 'follow',
          title: '落地',
          projectId: 'proj_1',
          tagIds: ['tag_feature'],
          sourceTaskId: 'task_r',
        },
      ],
    })
    const [item] = groupResearch(lib, 'proj_1').open
    expect(item.followUps.map((entry) => entry.id)).toEqual(['follow'])
  })

  it('orders both groups pinned-first, then manual order', () => {
    const lib = library({
      tasks: [
        { id: 'a', title: 'a', tagIds: ['tag_research'], order: 1 },
        {
          id: 'done_old',
          title: 'old',
          tagIds: ['tag_research'],
          status: 'completed',
          completedAt: '2026-12-01T00:00:00.000Z',
          order: 2,
        },
        {
          id: 'done_pinned',
          title: 'pinned',
          tagIds: ['tag_research'],
          status: 'completed',
          completedAt: '2026-11-01T00:00:00.000Z',
          pinned: true,
          order: 90,
        },
        {
          id: 'done_new',
          title: 'new',
          tagIds: ['tag_research'],
          status: 'completed',
          completedAt: '2026-12-09T00:00:00.000Z',
          order: 3,
        },
      ],
    })
    expect(groupResearch(lib, null).done.map((item) => item.task.id)).toEqual([
      'done_pinned',
      'done_old',
      'done_new',
    ])
  })

  it('ignores deleted research tasks and other projects’ follow-ups', () => {
    const lib = library({
      tasks: [
        { id: 'gone', title: 'gone', tagIds: ['tag_research'], deletedAt: '2026-12-09T00:00:00.000Z' },
      ],
    })
    expect(groupResearch(lib, null).open).toEqual([])
  })
})

describe('followUpForMemo', () => {
  const item = (followUps: Task[]) => ({ task: task(), memos: [memo()], followUps })

  it('finds the follow-up by its sourceMemoId', () => {
    const followUp = task({ id: 'follow', sourceTaskId: 'task_r', sourceMemoId: 'memo_1' })
    expect(followUpForMemo(item([followUp]), 'memo_1')?.id).toBe('follow')
  })

  it('also recognises an older follow-up by the memo link in its notes', () => {
    const legacy = task({
      id: 'legacy',
      sourceTaskId: 'task_r',
      notes: '来源 memo：tiny-todo://memos/memo_1\n\n结论',
    })
    expect(followUpForMemo(item([legacy]), 'memo_1')?.id).toBe('legacy')
  })

  it('does not match a follow-up drafted from another memo', () => {
    const other = task({ id: 'other', sourceTaskId: 'task_r', sourceMemoId: 'memo_2' })
    expect(followUpForMemo(item([other]), 'memo_1')).toBeNull()
  })
})

describe('followUpDraft', () => {
  it('names the task after the memo and links both ends', () => {
    const research = task()
    const draft = followUpDraft(research, memo(), {
      id: 'proj_1',
      key: 'tinytodo',
      title: 'TinyTodo',
    } as never)
    expect(draft.title).toBe('落地：结论')
    expect(draft.notes).toContain('/tasks/task_r')
    expect(draft.notes).toContain('tiny-todo://memos/memo_1')
    expect(draft.notes).toContain('先做只读')
  })

  it('falls back to the research title when the memo has none', () => {
    const draft = followUpDraft(task(), memo({ title: '' }), null)
    expect(draft.title).toBe('落地：调研 git worktree')
  })

  it('truncates a very long memo but says so', () => {
    const long = 'x'.repeat(5000)
    const draft = followUpDraft(task(), memo({ body: long }), null)
    expect(draft.notes.length).toBeLessThan(long.length)
    expect(draft.notes).toContain('完整内容见原 memo')
  })

  it('keeps the links even when the memo is empty', () => {
    const draft = followUpDraft(task(), memo({ body: '' }), null)
    expect(draft.notes).toContain('/tasks/task_r')
  })
})
