/**
 * P0-6 — 同源任务聚合（提案）的 MCP 工具。
 *
 * 提案是一个轻实体：中心目标 + 来源链接 + 状态。任务通过 `proposalId`
 * 一对一归属（见 update_task / create_task），完成度由 `presentProposal`
 * 从名下任务实时推导——不在提案行里存计数，避免两边不一致。
 */
import { createId, PROPOSAL_STATUSES, type Library, type Proposal, type ProposalStatus } from '../../../src/shared/types'
import { canTransitionProposalStatus, proposalProgress } from '../../../src/shared/proposals'
import { createResolutionRecord } from '../../../src/shared/resolutions'
import { findProject, findProposal, presentProposal, text } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

function resolveStatus(value: unknown): ProposalStatus | null {
  return typeof value === 'string' && (PROPOSAL_STATUSES as string[]).includes(value)
    ? (value as ProposalStatus)
    : null
}

function resolveLinks(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
}

/**
 * 提案层级 — 父提案必须存在、同项目、且不能形成环。
 *
 * 六步流程只嵌套一层：父提案是顶层节点，子提案挂上去。这里仍按链走一遍，
 * 防止有人手动把两个节点互相指成父子。
 */
function resolveParent(
  library: Library,
  ref: string,
  projectId: string,
  selfId: string | null,
): string {
  const parent = findProposal(library, ref)
  if (!parent) throw new RpcToolError(`No proposal matching “${ref}”`)
  if (parent.id === selfId) throw new RpcToolError('a proposal cannot be its own parent')
  if (parent.projectId !== projectId) {
    throw new RpcToolError('the parent proposal must live in the same project')
  }
  let cursor: Proposal | undefined = parent
  for (let step = 0; step < library.proposals.length && cursor; step += 1) {
    if (cursor.id === selfId) throw new RpcToolError('that parent would create a cycle')
    const nextId: string | null = cursor.parentProposalId
    cursor = nextId ? library.proposals.find((item) => item.id === nextId && !item.deletedAt) : undefined
  }
  return parent.id
}

export const proposalsTools = [
  {
    name: 'list_proposals',
    title: 'List proposals',
    description:
      'List same-origin aggregation nodes (proposals) with derived progress and the ids of the cards attached to each. Filter by project, status or a text query.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Project title, key or tiny-todo:// link' },
        status: {
          type: 'string',
          enum: [...PROPOSAL_STATUSES],
          description: 'Filter by proposal status',
        },
        query: { type: 'string', description: 'Substring of the title or goal' },
        limit: { type: 'number', description: 'Default 50, max 200' },
      },
    },
  },
  {
    name: 'get_proposal',
    title: 'Get a proposal',
    description: 'Read one proposal with its goal, source links, derived progress and attached task ids.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'create_proposal',
    title: 'Create a proposal',
    description:
      'Create the centre node for a research document or a big discussion. Attach cards with update_task { proposalId }. A task belongs to at most one proposal; tags stay the cross-cutting filter.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        goal: { type: 'string', description: 'One sentence: what this line of work is for' },
        project: { type: 'string', description: 'Project title, key or tiny-todo:// link' },
        projectId: { type: 'string' },
        status: { type: 'string', enum: [...PROPOSAL_STATUSES] },
        sourceLinks: {
          type: 'array',
          items: { type: 'string' },
          description: 'Documents, memos or tiny-todo:// links this proposal came from',
        },
        parentProposalId: {
          type: ['string', 'null'],
          description:
            'Parent proposal (the ③ /to-tickets hand-off). Same project; null = top level. Only one level of nesting.',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_proposal',
    title: 'Update a proposal',
    description:
      'Update a proposal. `status: backlog` parks a raised-but-not-now proposal in the long-term plan; `drafting`/`active` move it into the working list. `status: done` is the human confirmation (requires every card done); `archived` hides it from the active list but can be restored or marked done directly once all cards are done. Detach a card with update_task { proposalId: null }.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        goal: { type: 'string' },
        status: { type: 'string', enum: [...PROPOSAL_STATUSES] },
        sourceLinks: { type: 'array', items: { type: 'string' } },
        parentProposalId: {
          type: ['string', 'null'],
          description: 'Attach to a parent proposal id/title, or null to detach',
        },
        project: { type: ['string', 'null'] },
        projectId: { type: ['string', 'null'] },
      },
      required: ['id'],
    },
  },
  {
    name: 'delete_proposal',
    title: 'Delete a proposal',
    description:
      'Soft-delete a proposal and detach every card from it. The cards themselves are kept.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
]

/** Dispatch the proposal tools; returns null when `name` belongs to another domain. */
export async function handleProposals(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, store, options, library, stamp } = ctx
  switch (name) {
    case 'list_proposals': {
      const project =
        typeof args.project === 'string' ? findProject(library, args.project) : undefined
      const status = resolveStatus(args.status)
      const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
      const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200)

      let proposals = library.proposals.filter((proposal) => !proposal.deletedAt)
      if (project) proposals = proposals.filter((proposal) => proposal.projectId === project.id)
      if (status) proposals = proposals.filter((proposal) => proposal.status === status)
      if (query) {
        proposals = proposals.filter(
          (proposal) =>
            proposal.title.toLowerCase().includes(query) ||
            proposal.goal.toLowerCase().includes(query),
        )
      }
      proposals = proposals
        .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt))
        .slice(0, limit)
      return text({
        count: proposals.length,
        proposals: proposals.map((proposal) => presentProposal(library, proposal)),
      })
    }

    case 'get_proposal': {
      const proposal = findProposal(library, String(args.id ?? ''))
      if (!proposal) throw new RpcToolError(`No proposal with id ${String(args.id ?? '')}`)
      return text(presentProposal(library, proposal))
    }

    case 'create_proposal': {
      const title = String(args.title ?? '').trim()
      if (!title) throw new RpcToolError('title is required')
      const projectRef =
        typeof args.projectId === 'string'
          ? args.projectId
          : typeof args.project === 'string'
            ? args.project
            : null
      if (!projectRef) throw new RpcToolError('project is required')
      const status = resolveStatus(args.status) ?? 'active'
      const links = resolveLinks(args.sourceLinks) ?? []
      const id = createId('proposal')

      const next = await store.write((lib) => {
        const project = findProject(lib, projectRef)
        if (!project) throw new RpcToolError(`No project matching “${projectRef}”`)
        const parentRef =
          typeof args.parentProposalId === 'string' ? args.parentProposalId.trim() : ''
        const parentProposalId = parentRef
          ? resolveParent(lib, parentRef, project.id, null)
          : null
        const proposal: Proposal = {
          id,
          projectId: project.id,
          title,
          goal: typeof args.goal === 'string' ? args.goal.trim() : '',
          status,
          sourceLinks: links,
          parentProposalId,
          order: Date.now(),
          createdAt: stamp,
          updatedAt: stamp,
          deletedAt: null,
        }
        return { ...lib, proposals: [...lib.proposals, proposal] }
      })
      options.onActivity?.({ tool: name, at: stamp })
      const proposal = next.proposals.find((item) => item.id === id)
      return text({ ok: true, proposal: proposal ? presentProposal(next, proposal) : null })
    }

    case 'update_proposal': {
      const id = String(args.id ?? '')
      const next = await store.write((lib) => {
        const proposal = findProposal(lib, id)
        if (!proposal) throw new RpcToolError(`No proposal with id ${id}`)
        const patch: Partial<Proposal> = { updatedAt: stamp }

        if (typeof args.title === 'string') patch.title = args.title.trim() || proposal.title
        if (typeof args.goal === 'string') patch.goal = args.goal
        if ('status' in args) {
          const status = resolveStatus(args.status)
          if (!status) throw new RpcToolError(`status must be ${PROPOSAL_STATUSES.join(', ')}`)
          if (
            status !== proposal.status &&
            !canTransitionProposalStatus(proposal.status, status, proposalProgress(lib, proposal.id))
          ) {
            throw new RpcToolError(
              `cannot change proposal status from ${proposal.status} to ${status}`,
            )
          }
          patch.status = status
        }
        const links = resolveLinks(args.sourceLinks)
        if (links) patch.sourceLinks = links
        if ('projectId' in args || 'project' in args) {
          const ref = 'projectId' in args ? args.projectId : args.project
          if (ref === null || ref === '') throw new RpcToolError('a proposal must stay in a project')
          if (typeof ref === 'string') {
            const project = findProject(lib, ref)
            if (!project) throw new RpcToolError(`No project matching “${ref}”`)
            patch.projectId = project.id
          }
        }

        const merged: Proposal = { ...proposal, ...patch }
        if ('parentProposalId' in args) {
          const ref = args.parentProposalId
          if (ref === null || ref === '') merged.parentProposalId = null
          else if (typeof ref === 'string') {
            merged.parentProposalId = resolveParent(lib, ref, merged.projectId, proposal.id)
          }
        }
        lib.proposals = lib.proposals.map((item) => (item.id === proposal.id ? merged : item))
        if (
          patch.status &&
          patch.status !== proposal.status &&
          (patch.status === 'done' || patch.status === 'archived')
        ) {
          lib.resolutions = [
            ...lib.resolutions,
            createResolutionRecord({
              kind: 'proposal-close',
              projectId: proposal.projectId,
              proposalId: proposal.id,
              note: patch.status,
              at: stamp,
            }),
          ]
        }
        return lib
      })
      options.onActivity?.({ tool: name, at: stamp })
      const proposal = findProposal(next, id)
      return text({ ok: true, proposal: proposal ? presentProposal(next, proposal) : null })
    }

    case 'delete_proposal': {
      const id = String(args.id ?? '')
      const next = await store.write((lib) => {
        const proposal = findProposal(lib, id)
        if (!proposal) throw new RpcToolError(`No proposal with id ${id}`)
        lib.proposals = lib.proposals.map((item) =>
          item.id === proposal.id ? { ...item, deletedAt: stamp, updatedAt: stamp } : item,
        )
        // 子提案还活着：父节点删了就把它们提回顶层，避免挂在一个看不见的父上。
        lib.proposals = lib.proposals.map((item) =>
          item.parentProposalId === proposal.id
            ? { ...item, parentProposalId: null, updatedAt: stamp }
            : item,
        )
        // 卡片本身保留，只是不再归属这个已删除的节点
        lib.tasks = lib.tasks.map((task) =>
          task.proposalId === proposal.id ? { ...task, proposalId: null, updatedAt: stamp } : task,
        )
        return lib
      })
      options.onActivity?.({ tool: name, at: stamp })
      return text({ ok: true, deleted: id, libraryUpdatedAt: next.updatedAt })
    }

    default:
      return null
  }
}
