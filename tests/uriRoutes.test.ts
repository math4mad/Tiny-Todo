import { describe, expect, it } from 'vitest'
import {
  areaUri,
  buildTodoRouteUri,
  parseRouteHash,
  parseTodoRoute,
  parseTodoUri,
  projectTabUri,
  projectUri,
  proposalUri,
  routeHash,
  tagUri,
  taskUri,
  todoRouteKey,
  viewUri,
  type TodoRoute,
} from '../src/shared/uri'
import { deriveTodoRoute } from '../src/lib/router'
import { ROUTER_HISTORY_LIMIT, routerActions, routerReducer } from '../src/store/routerSlice'
import { TODO_PROJECT_TABS } from '../src/shared/uri'
import { PROJECT_TABS } from '../src/store/uiSlice'
import { presentProposal } from '../backend/mcp/present'
import type { Library, Proposal } from '../src/shared/types'

describe('uri: typed TodoRoute contract', () => {
  const canonical: TodoRoute[] = [
    { kind: 'view', view: 'inbox' },
    { kind: 'view', view: 'today' },
    { kind: 'view', view: 'kanban' },
    { kind: 'view', view: 'skills' },
    { kind: 'view', view: 'links' },
    { kind: 'view', view: 'agents' },
    { kind: 'view', view: 'blackboard' },
    { kind: 'view', view: 'rooms' },
    { kind: 'area', id: 'area_1' },
    { kind: 'tag', id: 'tag_1' },
    { kind: 'project', project: 'tinytodo' },
    { kind: 'project', project: 'tinytodo', tab: 'board' },
    { kind: 'project', project: 'tinytodo', tab: 'proposals' },
    { kind: 'project', project: 'tinytodo', tab: 'chat' },
    { kind: 'proposal', project: 'tinytodo', proposalId: 'proposal_x' },
    { kind: 'task', project: 'tinytodo', taskId: 'task_1' },
    { kind: 'task', project: null, taskId: 'task_1' },
    { kind: 'memo', memoId: 'memo_1', project: null, taskId: null },
    { kind: 'memo', memoId: 'memo_1', project: 'tinytodo', taskId: 'task_1' },
    { kind: 'memo', memoId: 'memo_1', project: null, taskId: 'task_1' },
    { kind: 'skill', skillId: 'skill_1' },
  ]

  it('round-trips every canonical route through URI and hash', () => {
    for (const route of canonical) {
      const uri = buildTodoRouteUri(route)
      expect(parseTodoRoute(uri), uri).toEqual(route)
      expect(parseTodoRoute(buildTodoRouteUri(parseTodoRoute(uri)!)), uri).toEqual(route)
      const hash = routeHash(route)
      expect(hash, uri).toBeTruthy()
      expect(parseRouteHash(hash!), uri).toEqual(route)
      expect(todoRouteKey(parseTodoRoute(uri)!)).toBe(todoRouteKey(route))
    }
  })

  it('builds the human-friendly URI helpers', () => {
    expect(viewUri('today')).toBe('tiny-todo://today')
    expect(areaUri('a 1')).toBe('tiny-todo://areas/a%201')
    expect(tagUri('t1')).toBe('tiny-todo://tags/t1')
    expect(projectTabUri({ id: 'p1', key: 'tiny-todo' }, 'proposals')).toBe(
      'tiny-todo://projects/tiny-todo/proposals',
    )
    expect(projectTabUri('p1', 'board')).toBe('tiny-todo://projects/p1/board')
    expect(proposalUri({ id: 'p1', key: 'tinytodo' }, 'proposal_1')).toBe(
      'tiny-todo://projects/tinytodo/proposals/proposal_1',
    )
    expect(routeHash({ kind: 'project', project: 'tinytodo', tab: 'board' })).toBe(
      '#/projects/tinytodo/board',
    )
    expect(routeHash({ kind: 'unknown', raw: 'tiny-todo://x' })).toBeNull()
  })

  it('parses legacy aliases without changing their targets', () => {
    expect(parseTodoRoute(projectUri({ id: 'p1', key: 'tinytodo' }))).toEqual({
      kind: 'project',
      project: 'tinytodo',
    })
    expect(parseTodoRoute(projectUri({ id: 'p1' }))).toEqual({ kind: 'project', project: 'p1' })
    expect(parseTodoRoute(taskUri({ id: 'p1', key: 'tiny-todo' }, 'task_1'))).toEqual({
      kind: 'task',
      project: 'tiny-todo',
      taskId: 'task_1',
    })
    expect(parseTodoRoute('tiny-todo://projects/k/tasks/t/memos/m')).toEqual({
      kind: 'memo',
      memoId: 'm',
      project: 'k',
      taskId: 't',
    })
    expect(parseTodoRoute('tiny-todo://tasks/t/memos/m')).toEqual({
      kind: 'memo',
      memoId: 'm',
      project: null,
      taskId: 't',
    })
    expect(parseTodoRoute('tiny-todo://projects/k/tasks?x=1')).toEqual({
      kind: 'project',
      project: 'k',
    })
  })

  it('keeps the legacy parseTodoUri shape for existing callers', () => {
    expect(parseTodoUri('https://example.com')).toBeNull()
    expect(parseTodoUri('tiny-todo://nonsense')).toEqual({
      project: null,
      taskId: null,
      memoId: null,
      skillId: null,
    })
    expect(parseTodoUri('tiny-todo://projects/k/tasks/t')).toEqual({
      project: 'k',
      taskId: 't',
      memoId: null,
      skillId: null,
    })
    expect(parseTodoUri('tiny-todo://memos/m')).toEqual({
      project: null,
      taskId: null,
      memoId: 'm',
      skillId: null,
    })
    expect(parseTodoUri('tiny-todo://projects/k/tasks/t/memos/m')).toEqual({
      project: 'k',
      taskId: 't',
      memoId: 'm',
      skillId: null,
    })
    expect(parseTodoUri('tiny-todo://projects/k/proposals/p')).toEqual({
      project: 'k',
      taskId: null,
      memoId: null,
      skillId: null,
    })
    expect(parseTodoUri('tiny-todo://skills/s')).toEqual({
      project: null,
      taskId: null,
      memoId: null,
      skillId: 's',
    })
  })

  it('marks unknown todo paths as unknown and rejects non-todo strings', () => {
    expect(parseTodoRoute('https://example.com/today')).toBeNull()
    expect(parseTodoRoute('')).toBeNull()
    expect(parseTodoRoute('tiny-todo://')).toMatchObject({ kind: 'unknown' })
    expect(parseTodoRoute('tiny-todo://projects/k/not-a-tab')).toMatchObject({ kind: 'unknown' })
    expect(parseTodoRoute('tiny-todo://projects/k/tasks/t/extra')).toMatchObject({ kind: 'unknown' })
    expect(parseTodoRoute('tiny-todo://projects/k/tasks/t/memos/m/extra')).toMatchObject({
      kind: 'unknown',
    })
    expect(parseTodoRoute('tiny-todo://areas')).toMatchObject({ kind: 'unknown' })
    const broken = parseTodoRoute('tiny-todo://projects/%E0%A4%A/board')
    expect(broken).toMatchObject({ kind: 'unknown' })
  })

  it('parses hash forms and ignores empty hashes', () => {
    expect(parseRouteHash('')).toBeNull()
    expect(parseRouteHash('#')).toBeNull()
    expect(parseRouteHash('#/')).toBeNull()
    expect(parseRouteHash('#/today')).toEqual({ kind: 'view', view: 'today' })
    expect(parseRouteHash('projects/tinytodo/board')).toEqual({
      kind: 'project',
      project: 'tinytodo',
      tab: 'board',
    })
    expect(parseRouteHash('#/projects/tinytodo/proposals/proposal_1')).toEqual({
      kind: 'proposal',
      project: 'tinytodo',
      proposalId: 'proposal_1',
    })
    expect(parseRouteHash('#/nope')).toMatchObject({ kind: 'unknown' })
  })

  it('keeps the shared project tabs aligned with the ui list', () => {
    expect(new Set(TODO_PROJECT_TABS)).toEqual(new Set(PROJECT_TABS))
  })
})

describe('mcp: proposal presentation carries the deep link', () => {
  it('adds the canonical proposal URI when the project exists', () => {
    const project = {
      id: 'p1',
      key: 'tinytodo',
      title: 'TinyTodo',
      deletedAt: null,
    }
    const proposal = {
      id: 'proposal_1',
      projectId: 'p1',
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
    const library = { projects: [project], proposals: [proposal], tasks: [] }
    expect(presentProposal(library as unknown as Library, proposal).uri).toBe(
      'tiny-todo://projects/tinytodo/proposals/proposal_1',
    )
    const orphan = { ...proposal, projectId: 'gone' }
    const orphanLibrary = { projects: [project], proposals: [orphan], tasks: [] }
    expect(presentProposal(orphanLibrary as unknown as Library, orphan).uri).toBeNull()
  })
})

describe('router: deriveTodoRoute', () => {
  const projects = [
    { id: 'p1', key: 'tinytodo' },
    { id: 'p2' },
  ]
  const tasks = [
    { id: 'task_1', projectId: 'p1' },
    { id: 'task_2', projectId: null },
  ]
  const base = {
    view: { kind: 'today' },
    projectTabs: {},
    selectedTaskId: null,
    selectedSkillId: null,
    memoId: null,
    focusedProposalId: null,
    projects,
    tasks,
  }

  it('derives static views, area, tag and skill routes', () => {
    expect(deriveTodoRoute(base)).toEqual({ kind: 'view', view: 'today' })
    expect(deriveTodoRoute({ ...base, view: { kind: 'area', id: 'area_1' } })).toEqual({
      kind: 'area',
      id: 'area_1',
    })
    expect(deriveTodoRoute({ ...base, view: { kind: 'tag', id: 'tag_1' } })).toEqual({
      kind: 'tag',
      id: 'tag_1',
    })
    expect(deriveTodoRoute({ ...base, view: { kind: 'skills' } })).toEqual({
      kind: 'view',
      view: 'skills',
    })
    expect(
      deriveTodoRoute({ ...base, view: { kind: 'skills' }, selectedSkillId: 'skill_1' }),
    ).toEqual({ kind: 'skill', skillId: 'skill_1' })
  })

  it('derives a project route with its remembered tab, defaulting to board', () => {
    expect(deriveTodoRoute({ ...base, view: { kind: 'project', id: 'p1' } })).toEqual({
      kind: 'project',
      project: 'tinytodo',
      tab: 'board',
    })
    expect(
      deriveTodoRoute({
        ...base,
        view: { kind: 'project', id: 'p1' },
        projectTabs: { p1: 'proposals' },
      }),
    ).toEqual({ kind: 'project', project: 'tinytodo', tab: 'proposals' })
    // A project without a key falls back to its id.
    expect(deriveTodoRoute({ ...base, view: { kind: 'project', id: 'p2' } })).toEqual({
      kind: 'project',
      project: 'p2',
      tab: 'board',
    })
    // A focused proposal on the Proposals tab keeps its id in the route.
    expect(
      deriveTodoRoute({
        ...base,
        view: { kind: 'project', id: 'p1' },
        projectTabs: { p1: 'proposals' },
        focusedProposalId: 'proposal_1',
      }),
    ).toEqual({ kind: 'proposal', project: 'tinytodo', proposalId: 'proposal_1' })
  })

  it('derives task first, then memo on top', () => {
    expect(deriveTodoRoute({ ...base, selectedTaskId: 'task_1' })).toEqual({
      kind: 'task',
      project: 'tinytodo',
      taskId: 'task_1',
    })
    expect(deriveTodoRoute({ ...base, selectedTaskId: 'task_2' })).toEqual({
      kind: 'task',
      project: null,
      taskId: 'task_2',
    })
    expect(
      deriveTodoRoute({
        ...base,
        view: { kind: 'project', id: 'p1' },
        selectedTaskId: 'task_1',
        memoId: 'memo_1',
      }),
    ).toEqual({ kind: 'memo', memoId: 'memo_1', project: null, taskId: null })
  })

  it('falls back to unknown for a project view without an id', () => {
    expect(deriveTodoRoute({ ...base, view: { kind: 'project' } })).toEqual({
      kind: 'unknown',
      raw: 'view:project',
    })
  })
})

describe('router: slice history', () => {
  const fresh = () => routerReducer(undefined, { type: '@@init' })
  const view = (name: string): TodoRoute => ({ kind: 'tag', id: name })

  it('records, dedupes consecutive duplicates, and never records before boot', () => {
    let state = fresh()
    expect(state.index).toBe(-1)
    expect(state.booted).toBe(false)
    state = routerReducer(state, routerActions.record({ kind: 'view', view: 'today' }))
    state = routerReducer(state, routerActions.record({ kind: 'view', view: 'today' }))
    expect(state.history).toEqual([{ kind: 'view', view: 'today' }])
    expect(state.index).toBe(0)
    state = routerReducer(state, routerActions.markBooted())
    expect(state.booted).toBe(true)
  })

  it('back / forward move the cursor and bump applySeq; edges are no-ops', () => {
    let state = routerReducer(fresh(), routerActions.record(view('a')))
    state = routerReducer(state, routerActions.record(view('b')))
    state = routerReducer(state, routerActions.record(view('c')))
    expect(state.index).toBe(2)

    state = routerReducer(state, routerActions.back())
    expect(state.index).toBe(1)
    expect(state.applySeq).toBe(1)
    state = routerReducer(state, routerActions.back())
    expect(state.index).toBe(0)
    expect(state.applySeq).toBe(2)
    state = routerReducer(state, routerActions.back())
    expect(state.index).toBe(0)
    expect(state.applySeq).toBe(2)

    state = routerReducer(state, routerActions.forward())
    expect(state.index).toBe(1)
    expect(state.applySeq).toBe(3)
    state = routerReducer(state, routerActions.forward())
    state = routerReducer(state, routerActions.forward())
    expect(state.index).toBe(2)
    expect(state.applySeq).toBe(4)
  })

  it('navigating after back truncates the forward branch', () => {
    let state = routerReducer(fresh(), routerActions.record(view('a')))
    state = routerReducer(state, routerActions.record(view('b')))
    state = routerReducer(state, routerActions.record(view('c')))
    state = routerReducer(state, routerActions.back())
    state = routerReducer(state, routerActions.record(view('d')))
    expect(state.history).toEqual([view('a'), view('b'), view('d')])
    expect(state.index).toBe(2)
  })

  it('caps history at ROUTER_HISTORY_LIMIT', () => {
    let state = fresh()
    for (let i = 0; i < ROUTER_HISTORY_LIMIT + 8; i += 1) {
      state = routerReducer(state, routerActions.record(view(`t${i}`)))
    }
    expect(state.history).toHaveLength(ROUTER_HISTORY_LIMIT)
    expect(state.history[0]).toEqual(view('t8'))
    expect(state.history[state.history.length - 1]).toEqual(
      view(`t${ROUTER_HISTORY_LIMIT + 7}`),
    )
    expect(state.index).toBe(ROUTER_HISTORY_LIMIT - 1)
  })

  it('dedupes by canonical URI so equivalent route objects do not duplicate', () => {
    let state = routerReducer(fresh(), routerActions.record({ kind: 'project', project: 'k', tab: 'board' }))
    state = routerReducer(state, routerActions.record({ kind: 'project', project: 'k', tab: 'board' }))
    expect(state.history).toHaveLength(1)
  })
})
