import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  canTransitionProposalStatus,
  effectiveProposalStatus,
  handoffTask,
  implementTask,
  proposalAllTasksDone,
  proposalProgress,
  proposalReadyToClose,
  proposalRowClosable,
  proposalRows,
  proposalTasks,
  proposalsForProject,
  proposalsForTask,
  splitProposalRows,
} from '../src/shared/proposals'
import { entitiesActions, entitiesReducer } from '../src/store/librarySlice'
import { handleProposals } from '../backend/mcp/tools/proposals'
import { RpcToolError, type Json, type McpOptions, type McpStore, type ToolCallContext } from '../backend/mcp/types'
import type { Library } from '../src/shared/types'

/**
 * P0-6 — 同源任务聚合：归属字段的持久化形状与完成度推导。
 *
 * 归属规则是“一张卡最多属于一个提案”，完成度不落库，所以这两件事都在
 * shared 层用纯函数测掉。
 */
function libraryRaw() {
  return {
    version: 14,
    projects: [{ id: 'p1', title: 'Tiny-Todo', order: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }],
    proposals: [
      {
        id: 'proposal_1',
        projectId: 'p1',
        title: 'TaroBird 调研采纳',
        goal: '把调研结论拆成可执行的卡片',
        status: 'active',
        sourceLinks: ['Research/report.md', '', 42, 'tiny-todo://projects/tinytodo/tasks/task_1'],
        order: 1,
        createdAt: '2026-12-13T02:00:00.000Z',
        updatedAt: '2026-12-13T02:00:00.000Z',
      },
      { projectId: 'p1', title: 'no id — dropped' },
    ],
    tasks: [
      {
        id: 't1',
        title: 'P0-1 设置注册表',
        projectId: 'p1',
        status: 'completed',
        stage: 'done',
        proposalId: 'proposal_1',
        order: 1,
        createdAt: '2026-12-13T02:00:00.000Z',
        updatedAt: '2026-12-13T02:00:00.000Z',
      },
      {
        id: 't2',
        title: 'P0-2 快照',
        projectId: 'p1',
        status: 'completed',
        stage: 'done',
        proposalId: 'proposal_1',
        order: 2,
        createdAt: '2026-12-13T02:00:00.000Z',
        updatedAt: '2026-12-13T02:00:00.000Z',
      },
      {
        id: 't3',
        title: 'P0-3 审计',
        projectId: 'p1',
        status: 'open',
        stage: 'doing',
        proposalId: 'proposal_1',
        order: 3,
        createdAt: '2026-12-13T02:00:00.000Z',
        updatedAt: '2026-12-13T02:00:00.000Z',
      },
      {
        id: 't4',
        title: 'unrelated',
        projectId: 'p1',
        status: 'open',
        stage: 'todo',
        order: 4,
        createdAt: '2026-12-13T02:00:00.000Z',
        updatedAt: '2026-12-13T02:00:00.000Z',
      },
      {
        id: 't5',
        title: 'deleted card',
        projectId: 'p1',
        status: 'open',
        stage: 'todo',
        proposalId: 'proposal_1',
        deletedAt: '2026-12-13T03:00:00.000Z',
        order: 5,
        createdAt: '2026-12-13T02:00:00.000Z',
        updatedAt: '2026-12-13T03:00:00.000Z',
      },
    ],
  }
}

describe('proposal normalization', () => {
  it('keeps the proposal and each card’s proposalId', () => {
    const library = normalizeLibrary(libraryRaw())
    expect(library.proposals).toHaveLength(1)
    expect(library.proposals[0]).toMatchObject({
      id: 'proposal_1',
      projectId: 'p1',
      status: 'active',
    })
    // 空字符串与非字符串来源被过滤，链接保留
    expect(library.proposals[0].sourceLinks).toEqual([
      'Research/report.md',
      'tiny-todo://projects/tinytodo/tasks/task_1',
    ])
    expect(library.tasks.find((task) => task.id === 't1')?.proposalId).toBe('proposal_1')
    expect(library.tasks.find((task) => task.id === 't4')?.proposalId).toBeNull()
  })

  it('falls back to drafting for unknown statuses', () => {
    const raw = libraryRaw()
    raw.proposals[0].status = 'whatever'
    const library = normalizeLibrary(raw)
    expect(library.proposals[0].status).toBe('drafting')
  })
})

describe('proposal progress', () => {
  const library = normalizeLibrary(libraryRaw())

  it('counts live cards only and derives the percentage', () => {
    expect(proposalProgress(library, 'proposal_1')).toEqual({
      total: 3,
      done: 2,
      open: 1,
      doing: 1,
      percent: 66,
    })
    expect(proposalTasks(library, 'proposal_1').map((task) => task.id)).toEqual(['t1', 't2', 't3'])
  })

  it('is empty for a proposal with no cards', () => {
    expect(proposalProgress(library, 'missing')).toEqual({
      total: 0,
      done: 0,
      open: 0,
      doing: 0,
      percent: 0,
    })
  })

  it('suggests closing only when every card is done', () => {
    const proposal = library.proposals[0]
    expect(proposalReadyToClose(proposal, proposalProgress(library, proposal.id))).toBe(false)

    const allDone = normalizeLibrary({
      ...libraryRaw(),
      tasks: libraryRaw().tasks.map((task) => ({ ...task, status: 'completed', stage: 'done' })),
    })
    expect(proposalReadyToClose(allDone.proposals[0], proposalProgress(allDone, 'proposal_1'))).toBe(
      true,
    )
  })
})

describe('proposals per project', () => {
  it('skips deleted proposals and other projects', () => {
    const raw = libraryRaw()
    raw.proposals.push({
      id: 'proposal_2',
      projectId: 'p2',
      title: 'Other project',
      status: 'active',
      order: 2,
      createdAt: '2026-12-13T02:00:00.000Z',
      updatedAt: '2026-12-13T02:00:00.000Z',
    })
    raw.proposals.push({
      id: 'proposal_3',
      projectId: 'p1',
      title: 'Deleted',
      status: 'active',
      deletedAt: '2026-12-13T04:00:00.000Z',
      order: 3,
      createdAt: '2026-12-13T02:00:00.000Z',
      updatedAt: '2026-12-13T04:00:00.000Z',
    })
    const library = normalizeLibrary(raw)
    expect(proposalsForProject(library, 'p1').map((proposal) => proposal.id)).toEqual([
      'proposal_1',
    ])
  })

  it('offers same-project proposals, or all when the card has no project', () => {
    const raw = libraryRaw()
    raw.proposals.push({
      id: 'proposal_2',
      projectId: 'p2',
      title: 'Other project',
      status: 'active',
      order: 2,
      createdAt: '2026-12-13T02:00:00.000Z',
      updatedAt: '2026-12-13T02:00:00.000Z',
    })
    const library = normalizeLibrary(raw)
    expect(proposalsForTask(library, 'p1').map((proposal) => proposal.id)).toEqual(['proposal_1'])
    expect(proposalsForTask(library, null).map((proposal) => proposal.id)).toEqual([
      'proposal_1',
      'proposal_2',
    ])
  })
})

/* ── Stage 53 — 提案层级 ───────────────────────────────────────────────── */

const proposal = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  projectId: 'p1',
  title: id,
  status: 'active',
  order: 1,
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
  ...extra,
})

describe('proposal nesting', () => {
  it('keeps parentProposalId and defaults to null', () => {
    const library = normalizeLibrary({
      proposals: [proposal('root'), proposal('child', { parentProposalId: 'root' })],
    })
    expect(library.proposals.find((item) => item.id === 'child')?.parentProposalId).toBe('root')
    expect(library.proposals.find((item) => item.id === 'root')?.parentProposalId).toBeNull()
  })

  it('groups one level: children sit beside their parent, deeper nodes return to the top', () => {
    const library = normalizeLibrary({
      proposals: [
        proposal('root'),
        proposal('child', { parentProposalId: 'root', order: 2 }),
        proposal('grand', { parentProposalId: 'child', order: 3 }),
        proposal('other', { projectId: 'p2', parentProposalId: 'root', order: 4 }),
      ],
    })
    const rows = proposalRows(library, 'p1')
    expect(rows.map((row) => row.proposal.id)).toEqual(['root', 'grand'])
    expect(rows[0].children.map((item) => item.id)).toEqual(['child'])
    expect(rows[1].children).toEqual([])
  })

  it('finds the ③ /to-tickets hand-off row', () => {
    const tasks = normalizeLibrary({
      tasks: [
        { id: 'a', title: '② 写 spec（/to-spec）' },
        { id: 'b', title: '③ 拆票（/to-tickets）' },
        { id: 'c', title: '④ 实现（/implement）' },
      ],
    }).tasks
    expect(handoffTask(tasks)?.id).toBe('b')
    const numbered = normalizeLibrary({
      tasks: [
        { id: 'b2', title: '③ 拆票' },
        { id: 'c2', title: '④ 实现' },
      ],
    }).tasks
    expect(handoffTask(numbered)?.id).toBe('b2')
    expect(handoffTask(tasks.filter((task) => !/to-tickets|③/.test(task.title)))).toBeNull()
  })

  it('finds the ④ /implement row that carries the child aggregate badge', () => {
    const tasks = normalizeLibrary({
      tasks: [
        { id: 'a', title: '③ 拆票（/to-tickets）' },
        { id: 'b', title: '④ 实现（/implement）' },
        { id: 'c', title: '⑤ 双轴评审（/code-review）' },
      ],
    }).tasks
    expect(implementTask(tasks)?.id).toBe('b')
    const numbered = normalizeLibrary({ tasks: [{ id: 'b2', title: '④ 实现' }] }).tasks
    expect(implementTask(numbered)?.id).toBe('b2')
    expect(implementTask(tasks.filter((task) => !/implement|④/.test(task.title)))).toBeNull()
  })
})

describe('parentProposalId write path (MCP)', () => {
  const makeContext = (library: Library, name: string, args: Json) => {
    let current = library
    const store: McpStore = {
      read: async () => current,
      write: async (mutate) => {
        current = mutate(current)
        return current
      },
    }
    const options: McpOptions = { store, token: 't', apiToken: 'a', port: 0, version: 'test' }
    const ctx: ToolCallContext = {
      name,
      args,
      library: current,
      stamp: '2026-12-14T12:00:00.000Z',
      store,
      options,
      broadcastChat: () => {},
      log: () => {},
    }
    return { ctx, read: () => current }
  }

  const library = () =>
    normalizeLibrary({
      projects: [
        { id: 'p1', key: 'p1', title: 'P1' },
        { id: 'p2', key: 'p2', title: 'P2' },
      ],
      proposals: [
        proposal('root'),
        proposal('child', { parentProposalId: null, order: 2 }),
        proposal('foreign', { projectId: 'p2', order: 3 }),
      ],
    })

  it('links a child and detaches with null', async () => {
    const linked = makeContext(library(), 'update_proposal', {
      id: 'child',
      parentProposalId: 'root',
    })
    await handleProposals(linked.ctx)
    expect(
      linked.read().proposals.find((item) => item.id === 'child')?.parentProposalId,
    ).toBe('root')

    const detached = makeContext(linked.read(), 'update_proposal', {
      id: 'child',
      parentProposalId: null,
    })
    await handleProposals(detached.ctx)
    expect(
      detached.read().proposals.find((item) => item.id === 'child')?.parentProposalId,
    ).toBeNull()
  })

  it('refuses cycles and cross-project parents', async () => {
    const cycle = makeContext(library(), 'update_proposal', {
      id: 'child',
      parentProposalId: 'root',
    })
    await handleProposals(cycle.ctx)

    const back = makeContext(cycle.read(), 'update_proposal', {
      id: 'root',
      parentProposalId: 'child',
    })
    await expect(handleProposals(back.ctx)).rejects.toBeInstanceOf(RpcToolError)

    const cross = makeContext(library(), 'update_proposal', {
      id: 'child',
      parentProposalId: 'foreign',
    })
    await expect(handleProposals(cross.ctx)).rejects.toBeInstanceOf(RpcToolError)
  })

  it('lifts children to the top when their parent is deleted', async () => {
    const linked = makeContext(library(), 'update_proposal', {
      id: 'child',
      parentProposalId: 'root',
    })
    await handleProposals(linked.ctx)
    const removed = makeContext(linked.read(), 'delete_proposal', { id: 'root' })
    await handleProposals(removed.ctx)
    expect(
      removed.read().proposals.find((item) => item.id === 'child')?.parentProposalId,
    ).toBeNull()
  })
})

describe('splitProposalRows — 可收尾折叠分区', () => {
  const task = (id: string, proposalId: string, status: 'open' | 'completed' = 'open') => ({
    id,
    title: id,
    projectId: 'p1',
    proposalId,
    status,
    stage: status === 'completed' ? 'done' : 'doing',
    createdAt: '2026-12-13T02:00:00.000Z',
    updatedAt: '2026-12-13T02:00:00.000Z',
  })

  it('可收尾 / done / archived 进折叠区，进行中留主区', () => {
    const lib = normalizeLibrary({
      projects: [{ id: 'p1', title: 'P', order: 1 }],
      proposals: [
        { id: 'active', projectId: 'p1', title: '进行中', status: 'active', order: 1 },
        { id: 'ready', projectId: 'p1', title: '可收尾', status: 'active', order: 2 },
        { id: 'done', projectId: 'p1', title: '已完成', status: 'done', order: 3 },
        { id: 'archived', projectId: 'p1', title: '已归档', status: 'archived', order: 4 },
        { id: 'drafting', projectId: 'p1', title: '草稿', status: 'drafting', order: 5 },
      ],
      tasks: [
        task('t1', 'active', 'open'),
        task('t2', 'active', 'open'),
        task('t3', 'ready', 'completed'),
        task('t4', 'drafting', 'open'),
      ],
    })
    const { active, closing } = splitProposalRows(lib, 'p1')
    expect(active.map((row) => row.proposal.id)).toEqual(['active', 'drafting'])
    expect(closing.map((row) => row.proposal.id)).toEqual(['ready', 'done', 'archived'])
  })

  it('留成 drafting 但任务都完成的提案按 active 展示并进入折叠区', () => {
    const lib = normalizeLibrary({
      projects: [{ id: 'p1', title: 'P', order: 1 }],
      proposals: [
        { id: 'draft-done', projectId: 'p1', title: '草稿但已完成', status: 'drafting', order: 1 },
        { id: 'draft-open', projectId: 'p1', title: '草稿进行中', status: 'drafting', order: 2 },
      ],
      tasks: [task('t1', 'draft-done', 'completed'), task('t2', 'draft-open', 'open')],
    })
    const doneProposal = lib.proposals.find((item) => item.id === 'draft-done')!
    const openProposal = lib.proposals.find((item) => item.id === 'draft-open')!
    expect(effectiveProposalStatus(doneProposal, proposalProgress(lib, 'draft-done'))).toBe('active')
    expect(effectiveProposalStatus(openProposal, proposalProgress(lib, 'draft-open'))).toBe('active')
    expect(proposalReadyToClose(doneProposal, proposalProgress(lib, 'draft-done'))).toBe(true)
    expect(proposalReadyToClose(openProposal, proposalProgress(lib, 'draft-open'))).toBe(false)
    const { active, closing } = splitProposalRows(lib, 'p1')
    expect(active.map((row) => row.proposal.id)).toEqual(['draft-open'])
    expect(closing.map((row) => row.proposal.id)).toEqual(['draft-done'])
  })

  it('有子卡的父提案自身没有任务卡时，所有子提案任务完成也进折叠区', () => {
    const lib = normalizeLibrary({
      projects: [{ id: 'p1', title: 'P', order: 1 }],
      proposals: [
        { id: 'root', projectId: 'p1', title: '父', status: 'active', order: 1 },
        { id: 'child_a', projectId: 'p1', title: '子 A', status: 'active', order: 2, parentProposalId: 'root' },
        { id: 'child_b', projectId: 'p1', title: '子 B', status: 'active', order: 3, parentProposalId: 'root' },
        { id: 'open_parent', projectId: 'p1', title: '父未完成', status: 'active', order: 4 },
        { id: 'child_done', projectId: 'p1', title: '子完成', status: 'active', order: 5, parentProposalId: 'open_parent' },
      ],
      tasks: [
        task('t1', 'child_a', 'completed'),
        task('t2', 'child_b', 'completed'),
        task('t3', 'open_parent', 'open'),
        task('t4', 'child_done', 'completed'),
      ],
    })
    const rows = proposalRows(lib, 'p1')
    const root = rows.find((row) => row.proposal.id === 'root')
    const openParent = rows.find((row) => row.proposal.id === 'open_parent')
    expect(root && proposalRowClosable(lib, root)).toBe(true)
    expect(openParent && proposalRowClosable(lib, openParent)).toBe(false)
    const { active, closing } = splitProposalRows(lib, 'p1')
    expect(active.map((row) => row.proposal.id)).toEqual(['open_parent'])
    expect(closing.map((row) => row.proposal.id)).toEqual(['root'])
  })

  it('子提案未全部完成时，无任务卡的父提案留在主区', () => {
    const lib = normalizeLibrary({
      projects: [{ id: 'p1', title: 'P', order: 1 }],
      proposals: [
        { id: 'root', projectId: 'p1', title: '父', status: 'active', order: 1 },
        { id: 'child_a', projectId: 'p1', title: '子 A', status: 'active', order: 2, parentProposalId: 'root' },
        { id: 'child_b', projectId: 'p1', title: '子 B', status: 'active', order: 3, parentProposalId: 'root' },
      ],
      tasks: [task('t1', 'child_a', 'completed'), task('t2', 'child_b', 'open')],
    })
    const row = proposalRows(lib, 'p1').find((item) => item.proposal.id === 'root')
    expect(row && proposalRowClosable(lib, row)).toBe(false)
    const { active, closing } = splitProposalRows(lib, 'p1')
    expect(active.map((item) => item.proposal.id)).toEqual(['root'])
    expect(closing).toEqual([])
  })

  it('父子行整行进折叠区，父可收尾但子未完成时留在主区', () => {
    const lib = normalizeLibrary({
      projects: [{ id: 'p1', title: 'P', order: 1 }],
      proposals: [
        { id: 'root', projectId: 'p1', title: '父', status: 'active', order: 1 },
        { id: 'child_a', projectId: 'p1', title: '子 A', status: 'active', order: 2, parentProposalId: 'root' },
        { id: 'child_b', projectId: 'p1', title: '子 B', status: 'archived', order: 3, parentProposalId: 'root' },
        { id: 'root2', projectId: 'p1', title: '父 2', status: 'active', order: 4 },
        { id: 'child2', projectId: 'p1', title: '子 2', status: 'active', order: 5, parentProposalId: 'root2' },
      ],
      tasks: [
        task('t1', 'root', 'completed'),
        task('t2', 'child_a', 'completed'),
        task('t3', 'root2', 'completed'),
        task('t4', 'child2', 'open'),
      ],
    })
    const rows = proposalRows(lib, 'p1')
    const root = rows.find((row) => row.proposal.id === 'root')
    const root2 = rows.find((row) => row.proposal.id === 'root2')
    expect(root && proposalRowClosable(lib, root)).toBe(true)
    expect(root2 && proposalRowClosable(lib, root2)).toBe(false)
    const { active, closing } = splitProposalRows(lib, 'p1')
    expect(active.map((row) => row.proposal.id)).toEqual(['root2'])
    expect(closing.map((row) => row.proposal.id)).toEqual(['root'])
  })
})

describe('proposalUpdated — 卡片菜单收尾', () => {
  it('标记完成 / 归档会更新 status 并移入折叠区', () => {
    const lib = normalizeLibrary({
      projects: [{ id: 'p1', title: 'P', order: 1 }],
      proposals: [
        { id: 'ready', projectId: 'p1', title: '可收尾', status: 'active', order: 1 },
      ],
      tasks: [{ id: 't1', title: 't1', projectId: 'p1', proposalId: 'ready', status: 'completed', stage: 'done' }],
    })
    const hydrated = entitiesReducer(undefined, entitiesActions.hydrate(lib))
    const done = entitiesReducer(
      hydrated,
      entitiesActions.proposalUpdated({ id: 'ready', patch: { status: 'done' } }),
    )
    expect(done.proposals.entities.ready?.status).toBe('done')
    const archived = entitiesReducer(
      done,
      entitiesActions.proposalUpdated({ id: 'ready', patch: { status: 'archived' } }),
    )
    expect(archived.proposals.entities.ready?.status).toBe('archived')
  })

  it('归档后可恢复 active / drafting，或直接补记 done', () => {
    const lib = normalizeLibrary({
      projects: [{ id: 'p1', title: 'P', order: 1 }],
      proposals: [
        { id: 'ready', projectId: 'p1', title: '可收尾', status: 'archived', order: 1 },
      ],
      tasks: [{ id: 't1', title: 't1', projectId: 'p1', proposalId: 'ready', status: 'completed', stage: 'done' }],
    })
    const archived = entitiesReducer(undefined, entitiesActions.hydrate(lib))
    const restored = entitiesReducer(
      archived,
      entitiesActions.proposalUpdated({ id: 'ready', patch: { status: 'active' } }),
    )
    expect(restored.proposals.entities.ready?.status).toBe('active')
    const draft = entitiesReducer(
      archived,
      entitiesActions.proposalUpdated({ id: 'ready', patch: { status: 'drafting' } }),
    )
    expect(draft.proposals.entities.ready?.status).toBe('drafting')
    const done = entitiesReducer(
      archived,
      entitiesActions.proposalUpdated({ id: 'ready', patch: { status: 'done' } }),
    )
    expect(done.proposals.entities.ready?.status).toBe('done')
    expect(done.tasks.entities.t1?.status).toBe('completed')
    expect(
      proposalProgress(
        { ...lib, proposals: Object.values(done.proposals.entities) as Library['proposals'] },
        'ready',
      ),
    ).toMatchObject({ total: 1, done: 1, percent: 100 })
  })

  it('ignores invalid transitions such as archived -> done while cards are open', () => {
    const lib = normalizeLibrary({
      projects: [{ id: 'p1', title: 'P', order: 1 }],
      proposals: [
        { id: 'archived', projectId: 'p1', title: '已归档', status: 'archived', order: 1 },
      ],
      tasks: [{ id: 't1', title: 't1', projectId: 'p1', proposalId: 'archived', status: 'open', stage: 'doing' }],
    })
    const hydrated = entitiesReducer(undefined, entitiesActions.hydrate(lib))
    const rejected = entitiesReducer(
      hydrated,
      entitiesActions.proposalUpdated({ id: 'archived', patch: { status: 'done' } }),
    )
    expect(rejected.proposals.entities.archived?.status).toBe('archived')
    expect(rejected.tasks.entities.t1?.status).toBe('open')
  })
})

describe('proposal status state machine', () => {
  const progress = (total: number, done: number) => ({ total, done, open: total - done, doing: 0, percent: total ? Math.floor((done / total) * 100) : 0 })

  it('allows archived to restore to active/drafting and mark done only when every card is done', () => {
    expect(proposalAllTasksDone(progress(5, 5))).toBe(true)
    expect(proposalAllTasksDone(progress(0, 0))).toBe(false)
    for (const to of ['active', 'drafting', 'done'] as const) {
      expect(canTransitionProposalStatus('archived', to, progress(5, 5))).toBe(true)
    }
    expect(canTransitionProposalStatus('archived', 'done', progress(5, 4))).toBe(false)
    expect(canTransitionProposalStatus('archived', 'done', progress(0, 0))).toBe(false)
    expect(canTransitionProposalStatus('archived', 'active', progress(5, 4))).toBe(true)
    expect(canTransitionProposalStatus('archived', 'drafting', progress(5, 4))).toBe(true)
  })

  it('keeps done reopenable/archivable, gates active -> done, and rejects no-op-invalid moves', () => {
    expect(canTransitionProposalStatus('done', 'active', progress(5, 5))).toBe(true)
    expect(canTransitionProposalStatus('done', 'archived', progress(5, 5))).toBe(true)
    expect(canTransitionProposalStatus('done', 'drafting', progress(5, 5))).toBe(false)
    expect(canTransitionProposalStatus('active', 'done', progress(5, 5))).toBe(true)
    expect(canTransitionProposalStatus('active', 'done', progress(5, 4))).toBe(false)
    expect(canTransitionProposalStatus('active', 'archived', progress(5, 4))).toBe(true)
    expect(canTransitionProposalStatus('active', 'drafting', progress(5, 4))).toBe(false)
    expect(canTransitionProposalStatus('drafting', 'active', progress(0, 0))).toBe(true)
    expect(canTransitionProposalStatus('drafting', 'done', progress(2, 2))).toBe(true)
    expect(canTransitionProposalStatus('active', 'active', progress(2, 1))).toBe(true)
  })
})

describe('proposal status transitions (MCP)', () => {
  const makeContext = (library: Library, name: string, args: Json) => {
    let current = library
    const store: McpStore = {
      read: async () => current,
      write: async (mutate) => {
        current = mutate(current)
        return current
      },
    }
    const options: McpOptions = { store, token: 't', apiToken: 'a', port: 0, version: 'test' }
    const ctx: ToolCallContext = {
      name,
      args,
      library: current,
      stamp: '2026-12-17T02:30:00.000Z',
      store,
      options,
      broadcastChat: () => {},
      log: () => {},
    }
    return { ctx, read: () => current }
  }

  const lib = (status: 'archived' | 'active' | 'done', cardStatus: 'completed' | 'open') =>
    normalizeLibrary({
      projects: [{ id: 'p1', key: 'p1', title: 'P1' }],
      proposals: [proposal('p', { status })],
      tasks: [
        { id: 't1', title: 't1', projectId: 'p1', proposalId: 'p', status: cardStatus, stage: cardStatus === 'completed' ? 'done' : 'doing' },
        { id: 't2', title: 't2', projectId: 'p1', proposalId: 'p', status: cardStatus, stage: cardStatus === 'completed' ? 'done' : 'doing' },
      ],
    })

  const parsed = (result: unknown) =>
    JSON.parse((result as { content: [{ text: string }] }).content[0].text) as {
      proposal: { status: string; progress: { done: number; total: number; percent: number } }
    }

  it('archived -> done / active / drafting succeeds and keeps derived progress', async () => {
    const done = makeContext(lib('archived', 'completed'), 'update_proposal', { id: 'p', status: 'done' })
    const result = parsed(await handleProposals(done.ctx))
    expect(result.proposal.status).toBe('done')
    expect(result.proposal.progress).toMatchObject({ done: 2, total: 2, percent: 100 })
    expect(done.read().tasks.every((task) => task.status === 'completed')).toBe(true)

    const active = makeContext(done.read(), 'update_proposal', { id: 'p', status: 'archived' })
    await handleProposals(active.ctx)
    const restored = makeContext(active.read(), 'update_proposal', { id: 'p', status: 'active' })
    const restoredResult = parsed(await handleProposals(restored.ctx))
    expect(restoredResult.proposal.status).toBe('active')
    expect(restoredResult.proposal.progress).toMatchObject({ done: 2, total: 2 })

    const archivedAgain = makeContext(restored.read(), 'update_proposal', { id: 'p', status: 'archived' })
    await handleProposals(archivedAgain.ctx)
    const draft = makeContext(archivedAgain.read(), 'update_proposal', { id: 'p', status: 'drafting' })
    expect(parsed(await handleProposals(draft.ctx)).proposal.status).toBe('drafting')
  })

  it('rejects archived -> done and active -> done while cards are still open', async () => {
    const archived = makeContext(lib('archived', 'open'), 'update_proposal', { id: 'p', status: 'done' })
    await expect(handleProposals(archived.ctx)).rejects.toBeInstanceOf(RpcToolError)
    expect(archived.read().proposals.find((item) => item.id === 'p')?.status).toBe('archived')

    const active = makeContext(lib('active', 'open'), 'update_proposal', { id: 'p', status: 'done' })
    await expect(handleProposals(active.ctx)).rejects.toBeInstanceOf(RpcToolError)
    expect(active.read().proposals.find((item) => item.id === 'p')?.status).toBe('active')
  })
})

describe('backlog — 中长期计划栏', () => {
  const task = (id: string, proposalId: string, status: 'open' | 'completed' = 'open') => ({
    id,
    title: id,
    projectId: 'p1',
    proposalId,
    status,
    stage: status === 'completed' ? 'done' : 'doing',
    createdAt: '2026-12-13T02:00:00.000Z',
    updatedAt: '2026-12-13T02:00:00.000Z',
  })

  it('normalizes and keeps a backlog proposal separate from active / closing', () => {
    const lib = normalizeLibrary({
      projects: [{ id: 'p1', title: 'P', order: 1 }],
      proposals: [
        { id: 'active', projectId: 'p1', title: '进行中', status: 'active', order: 1 },
        { id: 'later', projectId: 'p1', title: '中长期', status: 'backlog', order: 2 },
        { id: 'ready', projectId: 'p1', title: '可收尾', status: 'active', order: 3 },
      ],
      tasks: [
        task('t1', 'active', 'open'),
        task('t2', 'later', 'open'),
        task('t3', 'ready', 'completed'),
      ],
    })
    expect(lib.proposals.find((item) => item.id === 'later')?.status).toBe('backlog')
    const { active, backlog, closing } = splitProposalRows(lib, 'p1')
    expect(active.map((row) => row.proposal.id)).toEqual(['active'])
    expect(backlog.map((row) => row.proposal.id)).toEqual(['later'])
    expect(closing.map((row) => row.proposal.id)).toEqual(['ready'])
    const later = lib.proposals.find((item) => item.id === 'later')!
    expect(proposalReadyToClose(later, proposalProgress(lib, 'later'))).toBe(false)
  })

  it('allows promoting backlog and deferring active / archived proposals', () => {
    const progress = (total: number, done: number) => ({ total, done, open: total - done, doing: 0, percent: total ? Math.floor((done / total) * 100) : 0 })
    expect(canTransitionProposalStatus('backlog', 'active', progress(0, 0))).toBe(true)
    expect(canTransitionProposalStatus('backlog', 'drafting', progress(0, 0))).toBe(true)
    expect(canTransitionProposalStatus('backlog', 'archived', progress(0, 0))).toBe(true)
    expect(canTransitionProposalStatus('backlog', 'done', progress(2, 2))).toBe(true)
    expect(canTransitionProposalStatus('backlog', 'done', progress(0, 0))).toBe(false)
    expect(canTransitionProposalStatus('active', 'backlog', progress(2, 1))).toBe(true)
    expect(canTransitionProposalStatus('drafting', 'backlog', progress(0, 0))).toBe(true)
    expect(canTransitionProposalStatus('archived', 'backlog', progress(2, 1))).toBe(true)
    expect(canTransitionProposalStatus('done', 'backlog', progress(2, 2))).toBe(false)
  })
})
