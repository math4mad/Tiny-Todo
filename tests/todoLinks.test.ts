import { describe, expect, it } from 'vitest'
import { applyTodoRoute, markdownWithTodoLinks, navigateTodoLink, routeTodoLink } from '../src/lib/todoLinks'
import { makeMemo, makeProject, makeTask } from '../src/lib/tasks'
import { linkifyTodoUris, memoUri, projectUri, taskUri } from '../src/shared/uri'
import type { AppDispatch } from '../src/store'
import type { Memo, Project, Proposal, Task } from '../src/shared/types'

/** Collects the actions the navigator would dispatch, in order. */
function recorder() {
  const actions: { type: string; payload?: unknown }[] = []
  const dispatch = ((action: { type: string; payload?: unknown }) => {
    actions.push(action)
    return action
  }) as unknown as AppDispatch
  return { actions, dispatch }
}

const project = makeProject({ key: 'tiny-todo', title: 'TinyTodo' }) as Project
const otherProject = makeProject({ title: 'Other' }) as Project
const task = makeTask({ title: 'Wire the dock', projectId: project.id, stage: 'todo' }) as Task
const memo = makeMemo({ taskId: task.id, title: 'Notes', body: '# hi' }) as Memo
const looseMemo = makeMemo({ taskId: null, title: 'Loose', body: 'no task' }) as Memo
const proposal = {
  id: 'proposal_1',
  projectId: project.id,
  title: 'Route everything',
  goal: 'One URI contract',
  status: 'active',
  sourceLinks: [],
  parentProposalId: null,
  order: 0,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
} as Proposal

const ctx = (dispatch: AppDispatch) => ({
  dispatch,
  projects: [project, otherProject],
  memos: [memo, looseMemo],
  tasks: [task],
  proposals: [proposal],
})

describe('todoLinks: routing', () => {
  it('ignores anything that is not a todo link and toasts unknown todo routes', () => {
    const plain = recorder()
    expect(navigateTodoLink('https://example.com', ctx(plain.dispatch))).toBe(false)
    expect(plain.actions).toHaveLength(0)

    const broken = recorder()
    expect(navigateTodoLink('tiny-todo://nonsense', ctx(broken.dispatch))).toBe(true)
    expect(broken.actions).toHaveLength(1)
    expect(broken.actions[0].type).toBe('ui/showToast')
    expect(String((broken.actions[0].payload as { message: string }).message)).toContain('nonsense')
  })

  it('routes a static view and area / tag links', () => {
    const today = recorder()
    navigateTodoLink('tiny-todo://today', ctx(today.dispatch))
    expect(today.actions).toEqual([{ type: 'ui/setView', payload: { kind: 'today' } }])

    const area = recorder()
    navigateTodoLink('tiny-todo://areas/area_9', ctx(area.dispatch))
    expect(area.actions).toEqual([{ type: 'ui/setView', payload: { kind: 'area', id: 'area_9' } }])

    const tag = recorder()
    navigateTodoLink('tiny-todo://tags/tag_7', ctx(tag.dispatch))
    expect(tag.actions).toEqual([{ type: 'ui/setView', payload: { kind: 'tag', id: 'tag_7' } }])
  })

  it('opens a project tab and a proposal deep link', () => {
    const tab = recorder()
    navigateTodoLink('tiny-todo://projects/tiny-todo/board', ctx(tab.dispatch))
    expect(tab.actions.map((action) => action.type)).toEqual(['ui/setView', 'ui/setProjectTab'])
    expect(tab.actions[0].payload).toEqual({ kind: 'project', id: project.id })
    expect(tab.actions[1].payload).toEqual({ projectId: project.id, tab: 'board' })

    const deep = recorder()
    navigateTodoLink('tiny-todo://projects/tiny-todo/proposals/proposal_1', ctx(deep.dispatch))
    expect(deep.actions.map((action) => action.type)).toEqual([
      'ui/setView',
      'ui/setProjectTab',
      'ui/focusProposal',
    ])
    expect(deep.actions[1].payload).toEqual({ projectId: project.id, tab: 'proposals' })
    expect(deep.actions[2].payload).toBe('proposal_1')

    const missing = recorder()
    navigateTodoLink('tiny-todo://projects/tiny-todo/proposals/proposal_gone', ctx(missing.dispatch))
    expect(missing.actions).toHaveLength(1)
    expect(missing.actions[0].type).toBe('ui/showToast')
    expect(String((missing.actions[0].payload as { message: string }).message)).toContain('proposal_gone')

    // The path names a project; a proposal from another project is rejected.
    const wrongProject = recorder()
    navigateTodoLink('tiny-todo://projects/other/proposals/proposal_1', ctx(wrongProject.dispatch))
    expect(wrongProject.actions).toHaveLength(1)
    expect(wrongProject.actions[0].type).toBe('ui/showToast')
  })

  it('opens a Stage note on its project stages tab', () => {
    const { actions, dispatch } = recorder()
    navigateTodoLink('tiny-todo://projects/tiny-todo/stages/Stage84.md', ctx(dispatch))
    expect(actions.map((action) => action.type)).toEqual([
      'ui/setView',
      'ui/setProjectTab',
      'ui/focusStage',
    ])
    expect(actions[1].payload).toEqual({ projectId: project.id, tab: 'stages' })
    expect(actions[2].payload).toBe('Stage84.md')

    const missing = recorder()
    navigateTodoLink('tiny-todo://projects/nope/stages/Stage84.md', ctx(missing.dispatch))
    expect(missing.actions).toHaveLength(1)
    expect(missing.actions[0].type).toBe('ui/showToast')
  })

  it('opens a Research report on its project research tab', () => {
    const { actions, dispatch } = recorder()
    navigateTodoLink('tiny-todo://projects/tiny-todo/research/调研报告.md', ctx(dispatch))
    expect(actions.map((action) => action.type)).toEqual([
      'ui/setView',
      'ui/setProjectTab',
      'ui/focusResearch',
    ])
    expect(actions[1].payload).toEqual({ projectId: project.id, tab: 'research' })
    expect(actions[2].payload).toBe('调研报告.md')

    const missing = recorder()
    navigateTodoLink('tiny-todo://projects/nope/research/调研报告.md', ctx(missing.dispatch))
    expect(missing.actions).toHaveLength(1)
    expect(missing.actions[0].type).toBe('ui/showToast')
  })

  it('opens a task inside its project', () => {
    const { actions, dispatch } = recorder()
    expect(navigateTodoLink(taskUri(project, task.id), ctx(dispatch))).toBe(true)
    expect(actions.map((action) => action.type)).toEqual([
      'ui/setView',
      'ui/selectTask',
      'ui/setDetailOpen',
    ])
    expect(actions[0].payload).toEqual({ kind: 'project', id: project.id })
  })

  it('opens a memo, and its task when it has one', () => {
    const { actions, dispatch } = recorder()
    navigateTodoLink(memoUri(memo.id), ctx(dispatch))
    expect(actions.map((action) => action.type)).toEqual([
      'ui/setView',
      'ui/selectTask',
      'ui/setDetailOpen',
      'ui/openMemo',
    ])

    const loose = recorder()
    navigateTodoLink(memoUri(looseMemo.id), ctx(loose.dispatch))
    expect(loose.actions.map((action) => action.type)).toEqual(['ui/openMemo'])
  })

  it('takes a memo link that carries the task in front of it', () => {
    const { actions, dispatch } = recorder()
    navigateTodoLink(`${taskUri(project, task.id)}/memos/${memo.id}`, ctx(dispatch))
    expect(actions.map((action) => action.type)).toContain('ui/openMemo')
  })

  it('says why a stale link did nothing instead of opening a browser', () => {
    const { actions, dispatch } = recorder()
    navigateTodoLink('tiny-todo://projects/tiny-todo/tasks/task_gone', ctx(dispatch))
    expect(actions).toHaveLength(1)
    expect(actions[0].type).toBe('ui/showToast')
    expect(String((actions[0].payload as { message: string }).message)).toContain('task_gone')

    const missingProject = recorder()
    navigateTodoLink('tiny-todo://projects/nope/tasks', ctx(missingProject.dispatch))
    expect(missingProject.actions[0].type).toBe('ui/showToast')
  })

  it('routes a skill link to the skill browser', () => {
    const { actions, dispatch } = recorder()
    routeTodoLink(
      { project: null, taskId: null, memoId: null, skillId: 'skill_x' },
      ctx(dispatch),
    )
    expect(actions.map((action) => action.type)).toEqual(['ui/setView', 'ui/selectSkill'])
  })

  it('finds the project by key as well as by id', () => {
    const byKey = recorder()
    navigateTodoLink(projectUri(project), ctx(byKey.dispatch))
    expect(byKey.actions[0].payload).toEqual({ kind: 'project', id: project.id })

    const byId = recorder()
    navigateTodoLink(projectUri({ id: project.id }), ctx(byId.dispatch))
    expect(byId.actions[0].payload).toEqual({ kind: 'project', id: project.id })
  })

  it('reports whether a route could be applied', () => {
    const ok = recorder()
    expect(
      applyTodoRoute({ kind: 'view', view: 'today' }, ctx(ok.dispatch)),
    ).toBe(true)

    const unknown = recorder()
    expect(
      applyTodoRoute({ kind: 'unknown', raw: 'tiny-todo://x' }, ctx(unknown.dispatch)),
    ).toBe(false)
    expect(unknown.actions.map((action) => action.type)).toEqual(['ui/showToast'])

    const missingTask = recorder()
    expect(
      applyTodoRoute(
        { kind: 'task', project: 'tiny-todo', taskId: 'task_gone' },
        ctx(missingTask.dispatch),
      ),
    ).toBe(false)
    expect(missingTask.actions.map((action) => action.type)).toEqual(['ui/showToast'])

    const missingProject = recorder()
    expect(
      applyTodoRoute({ kind: 'project', project: 'nope', tab: 'board' }, ctx(missingProject.dispatch)),
    ).toBe(false)
    expect(missingProject.actions.map((action) => action.type)).toEqual(['ui/showToast'])

    const missingMemo = recorder()
    expect(
      applyTodoRoute(
        { kind: 'memo', memoId: 'memo_gone', project: null, taskId: null },
        ctx(missingMemo.dispatch),
      ),
    ).toBe(false)
    expect(missingMemo.actions.map((action) => action.type)).toEqual(['ui/showToast'])
  })

  it('applies route query params after the core route action', () => {
    const rec = recorder()
    const result = applyTodoRoute(
      { kind: 'view', view: 'today', params: { q: 'road', scope: 'p1' } },
      ctx(rec.dispatch),
    )
    expect(result).toBe(true)
    expect(rec.actions.map((action) => action.type)).toEqual(['ui/setView', 'ui/applyRouteQuery'])
    expect(rec.actions[1].payload).toEqual({ q: 'road', scope: 'p1' })

    const locationRec = recorder()
    applyTodoRoute(
      { kind: 'view', view: 'inbox' },
      ctx(locationRec.dispatch),
      { resetQuery: true },
    )
    expect(locationRec.actions.map((action) => action.type)).toEqual([
      'ui/setView',
      'ui/applyRouteQuery',
    ])
    expect(locationRec.actions[1].payload).toEqual({})
  })

  it('opens a memo whose task context is gone without selecting the dead task', () => {
    const orphan = makeMemo({ taskId: 'task_gone', title: 'Orphan', body: 'body' }) as Memo
    const rec = recorder()
    const result = applyTodoRoute(
      { kind: 'memo', memoId: orphan.id, project: null, taskId: null },
      {
        dispatch: rec.dispatch,
        projects: [],
        memos: [orphan],
        tasks: [],
        proposals: [],
      },
    )
    expect(result).toBe(true)
    expect(rec.actions.map((action) => action.type)).toEqual(['ui/openMemo'])
    expect(rec.actions[0].payload).toBe(orphan.id)
  })
})

describe('todoLinks: chat text', () => {
  const join = (text: string) =>
    linkifyTodoUris(text)
      .map((segment) => segment.text)
      .join('')

  it('leaves text without links in one plain segment', () => {
    expect(linkifyTodoUris('no links here')).toEqual([{ text: 'no links here' }])
  })

  it('finds a bare URI and keeps the surrounding text', () => {
    const uri = 'tiny-todo://projects/tinytodo/tasks/task_1'
    const segments = linkifyTodoUris(`推进 ${uri} 这条`)
    expect(segments).toEqual([{ text: '推进 ' }, { text: uri, href: uri }, { text: ' 这条' }])
    expect(join(`推进 ${uri} 这条`)).toBe(`推进 ${uri} 这条`)
  })

  it('keeps a trailing sentence punctuation out of the href', () => {
    const segments = linkifyTodoUris('看这条 tiny-todo://tasks/task_1。还有 tiny-todo://tasks/task_2.')
    expect(segments.filter((segment) => segment.href).map((segment) => segment.href)).toEqual([
      'tiny-todo://tasks/task_1',
      'tiny-todo://tasks/task_2',
    ])
    expect(segments.map((segment) => segment.text).join('')).toBe(
      '看这条 tiny-todo://tasks/task_1。还有 tiny-todo://tasks/task_2.',
    )
  })

  it('understands the markdown form and marks it so renderers leave it alone', () => {
    const segments = linkifyTodoUris('见 [另一张卡](tiny-todo://projects/x/tasks/task_9)')
    expect(segments[1]).toEqual({
      text: '[另一张卡](tiny-todo://projects/x/tasks/task_9)',
      href: 'tiny-todo://projects/x/tasks/task_9',
      markdown: true,
    })
  })

  it('finds several links in one message', () => {
    const segments = linkifyTodoUris('tiny-todo://tasks/a 和 tiny-todo://memos/m')
    expect(segments.filter((segment) => segment.href)).toHaveLength(2)
    expect(join('tiny-todo://tasks/a 和 tiny-todo://memos/m')).toBe(
      'tiny-todo://tasks/a 和 tiny-todo://memos/m',
    )
  })
})

describe('todoLinks: markdown chat bubbles', () => {
  it('wraps bare URIs so the markdown renderer makes an anchor', () => {
    expect(markdownWithTodoLinks('推进 tiny-todo://tasks/a')).toBe(
      '推进 [tiny-todo://tasks/a](tiny-todo://tasks/a)',
    )
  })

  it('does not double-wrap an existing markdown link', () => {
    const source = '见 [卡](tiny-todo://tasks/a)'
    expect(markdownWithTodoLinks(source)).toBe(source)
  })

  it('leaves code alone', () => {
    const source = '```\ntiny-todo://tasks/a\n``` 和 `tiny-todo://tasks/b`'
    expect(markdownWithTodoLinks(source)).toBe(source)
  })
})
