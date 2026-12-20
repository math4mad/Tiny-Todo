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
  researchUri,
  routeBaseKey,
  routeHash,
  stageUri,
  tagUri,
  taskUri,
  todoRouteKey,
  viewUri,
  withTodoRouteParams,
  withoutTodoRouteParam,
  type TodoRoute,
} from '../src/shared/uri'
import {
  backgroundRoute,
  deriveTodoRoute,
  fallbackMemoRoute,
  fallbackTaskRoute,
  guardFallbackRoute,
  routeChangeMode,
  routeStillValid,
} from '../src/lib/router'
import { ALL_TASKS } from '../src/shared/filters'
import { uiActions, uiReducer } from '../src/store/uiSlice'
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
    { kind: 'view', view: 'blackboard' },
    { kind: 'area', id: 'area_1' },
    { kind: 'tag', id: 'tag_1' },
    { kind: 'project', project: 'tinytodo' },
    { kind: 'project', project: 'tinytodo', tab: 'board' },
    { kind: 'project', project: 'tinytodo', tab: 'proposals' },
    { kind: 'proposal', project: 'tinytodo', proposalId: 'proposal_x' },
    { kind: 'stage', project: 'tinytodo', stage: 'Stage84.md' },
    { kind: 'stage', project: 'tinytodo', stage: 'Stage/Stage84.md' },
    { kind: 'research', project: 'tinytodo', research: '调研报告.md' },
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
    expect(stageUri({ id: 'p1', key: 'tinytodo' }, 'Stage84.md')).toBe(
      'tiny-todo://projects/tinytodo/stages/Stage84.md',
    )
    expect(stageUri('tinytodo', 'Stage/Stage84.md')).toBe(
      'tiny-todo://projects/tinytodo/stages/Stage84.md',
    )
    expect(parseTodoRoute('tiny-todo://projects/tinytodo/stages/Stage84.md')).toEqual({
      kind: 'stage',
      project: 'tinytodo',
      stage: 'Stage84.md',
    })
    expect(parseTodoRoute('tiny-todo://projects/tinytodo/stages/Stage/Stage6-feedback.md')).toEqual({
      kind: 'stage',
      project: 'tinytodo',
      stage: 'Stage/Stage6-feedback.md',
    })
    expect(parseTodoRoute('tiny-todo://projects/tinytodo/stages')).toEqual({
      kind: 'project',
      project: 'tinytodo',
      tab: 'stages',
    })
    expect(researchUri({ id: 'p1', key: 'tinytodo' }, '调研报告.md')).toBe(
      'tiny-todo://projects/tinytodo/research/%E8%B0%83%E7%A0%94%E6%8A%A5%E5%91%8A.md',
    )
    expect(researchUri('tinytodo', 'Research/调研报告.md')).toBe(
      'tiny-todo://projects/tinytodo/research/%E8%B0%83%E7%A0%94%E6%8A%A5%E5%91%8A.md',
    )
    expect(
      parseTodoRoute(
        'tiny-todo://projects/tinytodo/research/%E8%B0%83%E7%A0%94%E6%8A%A5%E5%91%8A.md',
      ),
    ).toEqual({ kind: 'research', project: 'tinytodo', research: '调研报告.md' })
    expect(parseTodoRoute('tiny-todo://projects/tinytodo/research/Research/a%20b.md')).toEqual({
      kind: 'research',
      project: 'tinytodo',
      research: 'Research/a b.md',
    })
    expect(parseTodoRoute('tiny-todo://projects/tinytodo/research')).toEqual({
      kind: 'project',
      project: 'tinytodo',
      tab: 'research',
    })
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

  it('round-trips URL query params for search, filters, agents tab and settings', () => {
    const withQuery: TodoRoute[] = [
      {
        kind: 'view',
        view: 'today',
        params: {
          q: 'road map',
          scope: 'proj_1',
          date: 'week',
          status: 'open',
          tag: 'tag_1',
        },
      },
      { kind: 'view', view: 'kanban', params: { scope: 'unassigned', date: 'overdue' } },
      { kind: 'project', project: 'tinytodo', tab: 'board', params: { settings: 'general' } },
    ]
    for (const route of withQuery) {
      const uri = buildTodoRouteUri(route)
      expect(uri, uri).toContain('?')
      expect(parseTodoRoute(uri), uri).toEqual(route)
      const hash = routeHash(route)
      expect(parseRouteHash(hash!), uri).toEqual(route)
    }
    expect(buildTodoRouteUri(withQuery[0])).toBe(
      'tiny-todo://today?q=road+map&scope=proj_1&date=week&status=open&tag=tag_1',
    )
    // Invalid / default query values are dropped on parse.
    expect(parseTodoRoute('tiny-todo://today?date=nope&scope=all')).toEqual({
      kind: 'view',
      view: 'today',
    })
    // Query params are part of route identity; stripping them restores the base key.
    expect(todoRouteKey(withQuery[0])).not.toBe(todoRouteKey({ kind: 'view', view: 'today' }))
    expect(routeBaseKey(withQuery[0])).toBe(routeBaseKey({ kind: 'view', view: 'today' }))
    expect(withoutTodoRouteParam(withQuery[2], 'settings')).toEqual({
      kind: 'project',
      project: 'tinytodo',
      tab: 'board',
    })
    expect(
      withTodoRouteParams({ kind: 'view', view: 'kanban' }, { q: 'x', settings: 'general' }),
    ).toEqual({ kind: 'view', view: 'kanban', params: { q: 'x', settings: 'general' } })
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
    detailOpen: true,
    searchQuery: '',
    filter: ALL_TASKS,
    settingsOpen: false,
    settingsSection: null,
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
    // Stage 85 — an open Stage note on the Stages tab keeps its file name.
    expect(
      deriveTodoRoute({
        ...base,
        view: { kind: 'project', id: 'p1' },
        projectTabs: { p1: 'stages' },
        focusedStage: 'Stage84.md',
      }),
    ).toEqual({ kind: 'stage', project: 'tinytodo', stage: 'Stage84.md' })
    // An open Research report on the Research tab keeps its file name too.
    expect(
      deriveTodoRoute({
        ...base,
        view: { kind: 'project', id: 'p1' },
        projectTabs: { p1: 'research' },
        focusedResearch: '调研报告.md',
      }),
    ).toEqual({ kind: 'research', project: 'tinytodo', research: '调研报告.md' })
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

  it('keeps shaped routes for missing entities so the guard can redirect them', () => {
    expect(
      deriveTodoRoute({ ...base, selectedTaskId: 'task_gone' }),
    ).toEqual({ kind: 'task', project: null, taskId: 'task_gone' })
    expect(
      deriveTodoRoute({
        ...base,
        view: { kind: 'project', id: 'project_gone' },
        projectTabs: { project_gone: 'list' },
      }),
    ).toEqual({ kind: 'project', project: 'project_gone', tab: 'list' })
  })

  it('attaches URL query params from search, filter, agents tab and settings', () => {
    const route = deriveTodoRoute({
      ...base,
      searchQuery: 'roadmap',
      filter: {
        scope: { kind: 'project', id: 'p1' },
        date: 'today',
        status: 'open',
        tagId: 'tag_1',
      },
      settingsOpen: true,
      settingsSection: 'general',
    })
    expect(route.params).toEqual({
      q: 'roadmap',
      scope: 'p1',
      date: 'today',
      status: 'open',
      tag: 'tag_1',
      settings: 'general',
    })
    expect(
      deriveTodoRoute({ ...base, settingsOpen: true, settingsSection: null }),
    ).toEqual({ kind: 'view', view: 'today', params: { settings: 'appearance' } })
    // Filter params also work with unassigned scope.
    expect(
      deriveTodoRoute({
        ...base,
        filter: { ...ALL_TASKS, scope: { kind: 'unassigned' }, date: 'overdue' },
      }).params,
    ).toEqual({ scope: 'unassigned', date: 'overdue' })
  })

  it('chooses replace for query-only changes and push for navigation / sub-tabs / opening settings', () => {
    const today: TodoRoute = { kind: 'view', view: 'today' }
    expect(routeChangeMode(today, { kind: 'view', view: 'inbox' })).toBe('push')
    expect(
      routeChangeMode(today, { kind: 'view', view: 'today', params: { q: 'x' } }),
    ).toBe('replace')
    expect(
      routeChangeMode(
        { kind: 'view', view: 'today', params: { q: 'x', scope: 'p1' } },
        { kind: 'view', view: 'today', params: { q: 'y', scope: 'p1' } },
      ),
    ).toBe('replace')
    expect(
      routeChangeMode(
            ),
    ).toBe('push')
    expect(routeChangeMode(today, { kind: 'view', view: 'today', params: { settings: 'general' } })).toBe(
      'push',
    )
    expect(
      routeChangeMode(
        { kind: 'view', view: 'today', params: { settings: 'appearance' } },
        { kind: 'view', view: 'today', params: { settings: 'general' } },
      ),
    ).toBe('replace')
    expect(routeChangeMode({ kind: 'view', view: 'today', params: { q: 'x' } }, today)).toBe(
      'replace',
    )
  })

  it('only derives a task route while detailOpen is true', () => {
    expect(
      deriveTodoRoute({ ...base, selectedTaskId: 'task_1', detailOpen: false }),
    ).toEqual({ kind: 'view', view: 'today' })
    expect(
      deriveTodoRoute({
        ...base,
        view: { kind: 'project', id: 'p1' },
        selectedTaskId: 'task_1',
        detailOpen: false,
      }),
    ).toEqual({ kind: 'project', project: 'tinytodo', tab: 'board' })
    // A memo still wins over the closed detail flag.
    expect(
      deriveTodoRoute({
        ...base,
        selectedTaskId: 'task_1',
        detailOpen: false,
        memoId: 'memo_1',
      }),
    ).toEqual({ kind: 'memo', memoId: 'memo_1', project: null, taskId: null })
  })
})

describe('router: guards and overlay fallbacks', () => {
  const projects = [
    { id: 'p1', key: 'tinytodo' },
    { id: 'p2' },
  ]
  const tasks = [
    { id: 'task_1', projectId: 'p1', when: null },
    { id: 'task_loose', projectId: null, when: null },
  ]
  const memos = [{ id: 'memo_1', taskId: 'task_1' }]
  const proposals = [{ id: 'proposal_1', projectId: 'p1' }]
  const sources = {
    view: { kind: 'today' as const },
    projectTabs: {},
    projects,
    tasks,
    memos,
    proposals,
  }

  it('derives the page underneath an overlay and uses today when the page is gone', () => {
    expect(backgroundRoute({ kind: 'project', id: 'p1' }, projects, { p1: 'list' })).toEqual({
      kind: 'project',
      project: 'tinytodo',
      tab: 'list',
    })
    expect(
      backgroundRoute({ kind: 'project', id: 'gone' }, projects, {}),
    ).toEqual({ kind: 'view', view: 'today' })
    expect(backgroundRoute({ kind: 'area', id: 'area_1' }, projects, {})).toEqual({
      kind: 'area',
      id: 'area_1',
    })
    expect(backgroundRoute(undefined, projects, {})).toEqual({ kind: 'view', view: 'today' })
  })

  it('falls back from task / memo overlays to their parent route', () => {
    expect(
      fallbackTaskRoute({
        task: { projectId: 'p1' },
        projects,
        projectTabs: { p1: 'proposals' },
        view: { kind: 'today' },
      }),
    ).toEqual({ kind: 'project', project: 'tinytodo', tab: 'proposals' })
    expect(
      fallbackTaskRoute({
        task: { projectId: null },
        projects,
        projectTabs: {},
        view: { kind: 'inbox' },
      }),
    ).toEqual({ kind: 'view', view: 'inbox' })
    expect(
      fallbackMemoRoute({
        memo: { taskId: 'task_1' },
        tasks,
        projects,
        projectTabs: {},
        view: { kind: 'today' },
      }),
    ).toEqual({ kind: 'task', project: 'tinytodo', taskId: 'task_1' })
    expect(
      fallbackMemoRoute({
        memo: { taskId: 'task_gone' },
        tasks,
        projects,
        projectTabs: {},
        view: { kind: 'inbox' },
      }),
    ).toEqual({ kind: 'view', view: 'inbox' })
  })

  it('checks whether a route still points at a live entity', () => {
    expect(routeStillValid({ kind: 'task', project: 'tinytodo', taskId: 'task_1' }, sources)).toBe(true)
    expect(routeStillValid({ kind: 'memo', memoId: 'memo_1', project: null, taskId: null }, sources)).toBe(true)
    expect(routeStillValid({ kind: 'project', project: 'tinytodo', tab: 'board' }, sources)).toBe(true)
    expect(
      routeStillValid({ kind: 'proposal', project: 'tinytodo', proposalId: 'proposal_1' }, sources),
    ).toBe(true)
    expect(
      routeStillValid({ kind: 'stage', project: 'tinytodo', stage: 'Stage84.md' }, sources),
    ).toBe(true)
    expect(
      routeStillValid({ kind: 'stage', project: 'missing', stage: 'Stage84.md' }, sources),
    ).toBe(false)
    expect(
      routeStillValid({ kind: 'research', project: 'tinytodo', research: '调研报告.md' }, sources),
    ).toBe(true)
    expect(
      routeStillValid({ kind: 'research', project: 'missing', research: '调研报告.md' }, sources),
    ).toBe(false)
    expect(routeStillValid({ kind: 'unknown', raw: 'x' }, sources)).toBe(false)
    expect(
      routeStillValid(
        { kind: 'task', project: 'tinytodo', taskId: 'task_1' },
        {
          ...sources,
          tasks: [{ id: 'task_1', projectId: 'p1', deletedAt: 'now' }],
        },
      ),
    ).toBe(false)
    expect(
      routeStillValid({ kind: 'memo', memoId: 'memo_1', project: null, taskId: null }, {
        ...sources,
        memos: [{ id: 'memo_1', taskId: 'task_1', deletedAt: 'now' }],
      }),
    ).toBe(false)
    expect(
      routeStillValid({ kind: 'proposal', project: 'p2', proposalId: 'proposal_1' }, sources),
    ).toBe(false)
    expect(
      routeStillValid(
        { kind: 'project', project: 'tinytodo', tab: 'board' },
        { ...sources, projects: [{ id: 'p1', key: 'tinytodo', deletedAt: 'now' }] },
      ),
    ).toBe(false)
  })

  it('returns a safe fallback for stale / unknown routes and null when valid', () => {
    const validRoute: TodoRoute = { kind: 'task', project: 'tinytodo', taskId: 'task_1' }
    expect(guardFallbackRoute(validRoute, sources)).toBeNull()
    expect(
      guardFallbackRoute({ kind: 'task', project: 'tinytodo', taskId: 'task_gone' }, sources),
    ).toEqual({ kind: 'view', view: 'today' })
    expect(guardFallbackRoute({ kind: 'unknown', raw: 'nope' }, sources)).toEqual({
      kind: 'view',
      view: 'today',
    })
    // If the remembered background page was deleted too, land on today.
    expect(
      guardFallbackRoute(
        { kind: 'unknown', raw: 'nope' },
        { ...sources, view: { kind: 'project', id: 'p1' }, projects: [] },
      ),
    ).toEqual({ kind: 'view', view: 'today' })
    expect(
      guardFallbackRoute(
        { kind: 'task', project: 'tinytodo', taskId: 'task_gone' },
        { ...sources, params: { q: 'kept', scope: 'p1' } },
      ),
    ).toEqual({
      kind: 'view',
      view: 'today',
      params: { q: 'kept', scope: 'p1' },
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

  it('pushes explicitly and truncates the forward branch', () => {
    let state = routerReducer(fresh(), routerActions.push(view('a')))
    state = routerReducer(state, routerActions.push(view('b')))
    state = routerReducer(state, routerActions.back())
    expect(state.index).toBe(0)
    state = routerReducer(state, routerActions.push(view('c')))
    expect(state.history).toEqual([view('a'), view('c')])
    expect(state.index).toBe(1)
    // Pushing the current route is a no-op.
    const seq = state.applySeq
    state = routerReducer(state, routerActions.push(view('c')))
    expect(state.history).toEqual([view('a'), view('c')])
    expect(state.applySeq).toBe(seq)
  })

  it('replaces in place without moving the cursor or bumping applySeq', () => {
    let state = routerReducer(fresh(), routerActions.replace(view('a')))
    expect(state.history).toEqual([view('a')])
    expect(state.index).toBe(0)
    state = routerReducer(state, routerActions.push(view('b')))
    state = routerReducer(state, routerActions.replace(view('c')))
    expect(state.history).toEqual([view('a'), view('c')])
    expect(state.index).toBe(1)
    expect(state.applySeq).toBe(0)
  })

  it('redirects to the background route, collapsing a duplicate previous entry', () => {
    let state = routerReducer(fresh(), routerActions.push(view('a')))
    state = routerReducer(state, routerActions.push(view('b')))
    state = routerReducer(state, routerActions.push(view('c')))
    // Redirecting to the previous entry drops the stale current one.
    state = routerReducer(state, routerActions.redirect(view('b')))
    expect(state.history).toEqual([view('a'), view('b')])
    expect(state.index).toBe(1)
    expect(state.applySeq).toBe(1)
    // Otherwise the current entry is replaced.
    state = routerReducer(state, routerActions.redirect(view('d')))
    expect(state.history).toEqual([view('a'), view('d')])
    expect(state.index).toBe(1)
    expect(state.applySeq).toBe(2)
  })

  it('discards the forward branch when redirecting', () => {
    let state = routerReducer(fresh(), routerActions.push(view('a')))
    state = routerReducer(state, routerActions.push(view('b')))
    state = routerReducer(state, routerActions.push(view('c')))
    state = routerReducer(state, routerActions.back())
    state = routerReducer(state, routerActions.back())
    expect(state.index).toBe(0)
    state = routerReducer(state, routerActions.redirect(view('d')))
    expect(state.history).toEqual([view('d')])
    expect(state.index).toBe(0)
  })

  it('syncs the cursor to a browser history entry and records lastNav', () => {
    let state = routerReducer(fresh(), routerActions.record(view('a')))
    expect(state.lastNav).toBe('push')
    state = routerReducer(state, routerActions.record(view('b')))
    state = routerReducer(state, routerActions.replace(view('b2')))
    expect(state.lastNav).toBe('replace')
    state = routerReducer(state, routerActions.sync(0))
    expect(state.index).toBe(0)
    expect(state.lastNav).toBe('sync')
    expect(state.applySeq).toBe(1)
    const same = routerReducer(state, routerActions.sync(0))
    expect(same).toBe(state)
    expect(routerReducer(state, routerActions.sync(99))).toBe(state)
    state = routerReducer(state, routerActions.sync(1))
    expect(state.index).toBe(1)
    expect(state.applySeq).toBe(2)
  })

  it('pops to the previous entry, or applies the fallback on a cold entry', () => {
    let state = routerReducer(fresh(), routerActions.push(view('a')))
    state = routerReducer(state, routerActions.push(view('b')))
    state = routerReducer(state, routerActions.pop())
    expect(state.index).toBe(0)
    expect(state.applySeq).toBe(1)
    // At the first entry the fallback replaces it in place (forward kept).
    state = routerReducer(state, routerActions.pop(view('z')))
    expect(state.history).toEqual([view('z'), view('b')])
    expect(state.index).toBe(0)
    expect(state.applySeq).toBe(2)
    // A duplicate forward entry is dropped so Forward does not no-op.
    state = routerReducer(state, routerActions.pop(view('b')))
    expect(state.history).toEqual([view('b')])
    expect(state.index).toBe(0)
    let cold = routerReducer(fresh(), routerActions.pop(view('a')))
    expect(cold.history).toEqual([view('a')])
    expect(cold.index).toBe(0)
    expect(cold.applySeq).toBe(1)
  })
})

describe('ui: applyRouteQuery', () => {
  const initial = uiReducer(undefined, { type: '@@init' })

  it('applies query fields and resets to defaults when params are missing', () => {
    const applied = uiReducer(
      initial,
      uiActions.applyRouteQuery({
        q: 'budget',
        scope: 'proj_1',
        date: 'week',
        status: 'done',
        tag: 'tag_9',
        settings: 'general',
      }),
    )
    expect(applied.searchQuery).toBe('budget')
    expect(applied.filter).toEqual({
      scope: { kind: 'project', id: 'proj_1' },
      date: 'week',
      status: 'done',
      tagId: 'tag_9',
    })
    expect(applied.settingsOpen).toBe(true)
    expect(applied.settingsSection).toBe('general')

    const reset = uiReducer(applied, uiActions.applyRouteQuery(undefined))
    expect(reset.searchQuery).toBe('')
    expect(reset.filter).toEqual(ALL_TASKS)
    expect(reset.settingsOpen).toBe(false)
    expect(reset.settingsSection).toBeNull()

    const unassigned = uiReducer(
      initial,
      uiActions.applyRouteQuery({ scope: 'unassigned', date: 'overdue' }),
    )
    expect(unassigned.filter.scope).toEqual({ kind: 'unassigned' })
    expect(unassigned.filter.date).toBe('overdue')
  })
})
