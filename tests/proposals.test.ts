import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  handoffTask,
  implementTask,
  proposalProgress,
  proposalReadyToClose,
  proposalRows,
  proposalTasks,
  proposalsForProject,
  proposalsForTask,
} from '../src/shared/proposals'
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
