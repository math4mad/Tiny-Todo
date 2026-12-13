/**
 * P0-6 — 同源任务聚合（提案）的 MCP 工具。
 *
 * 提案是一个轻实体：中心目标 + 来源链接 + 状态。任务通过 `proposalId`
 * 一对一归属（见 update_task / create_task），完成度由 `presentProposal`
 * 从名下任务实时推导——不在提案行里存计数，避免两边不一致。
 */
import { createId, PROPOSAL_STATUSES, type Proposal, type ProposalStatus } from '../../../src/shared/types'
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
          enum: ['drafting', 'active', 'done', 'archived'],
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
        status: { type: 'string', enum: ['drafting', 'active', 'done', 'archived'] },
        sourceLinks: {
          type: 'array',
          items: { type: 'string' },
          description: 'Documents, memos or tiny-todo:// links this proposal came from',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_proposal',
    title: 'Update a proposal',
    description:
      'Update a proposal. `status: done` is the human confirmation; `archived` hides it from the active list. Detach a card with update_task { proposalId: null }.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        goal: { type: 'string' },
        status: { type: 'string', enum: ['drafting', 'active', 'done', 'archived'] },
        sourceLinks: { type: 'array', items: { type: 'string' } },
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
        const proposal: Proposal = {
          id,
          projectId: project.id,
          title,
          goal: typeof args.goal === 'string' ? args.goal.trim() : '',
          status,
          sourceLinks: links,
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
          if (!status) throw new RpcToolError('status must be drafting, active, done or archived')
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
        lib.proposals = lib.proposals.map((item) => (item.id === proposal.id ? merged : item))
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
