import { describe, expect, it } from 'vitest'
import { navigateTodoLink, routeTodoLink } from '../src/lib/todoLinks'
import { makeMemo, makeProject, makeTask } from '../src/lib/tasks'
import { memoUri, projectUri, taskUri } from '../src/shared/uri'
import type { AppDispatch } from '../src/store'
import type { Memo, Project, Task } from '../src/shared/types'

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

const ctx = (dispatch: AppDispatch) => ({
  dispatch,
  projects: [project, otherProject],
  memos: [memo, looseMemo],
  tasks: [task],
})

describe('todoLinks: routing', () => {
  it('ignores anything that is not a todo link', () => {
    const { dispatch } = recorder()
    expect(navigateTodoLink('https://example.com', ctx(dispatch))).toBe(false)
    expect(navigateTodoLink('tiny-todo://nonsense', ctx(dispatch))).toBe(true)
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
})
