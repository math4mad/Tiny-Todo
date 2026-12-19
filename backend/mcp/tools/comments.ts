/** MCP tool domain: Stage 81 anchored review comments. */
import {
  createReviewComment,
  hasCommentDelta,
  isReviewCommentAnchorKind,
  normalizeCommentDelta,
  resolveReviewComment,
  REVIEW_COMMENT_ANCHOR_KINDS,
  REVIEW_COMMENT_STATUSES,
} from '../../../src/shared/reviewComments'
import { findProject, findProposal, findTaskRef, text } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

export const commentsTools = [
  {
    name: 'list_review_comments',
    title: 'List review comments',
    description:
      'List anchored review comments (open / resolved / wontfix) filtered by taskId, proposalId, project or status. Comments carry anchor, author, body and resolution delta.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Task id or tiny-todo:// link' },
        proposalId: { type: 'string', description: 'Proposal id or title' },
        project: { type: 'string', description: 'Project title, key or link' },
        status: { type: 'string', enum: [...REVIEW_COMMENT_STATUSES] },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'add_review_comment',
    title: 'Add an anchored review comment',
    description:
      'Add a review comment anchored to a checklist item, task notes, run evidence, evidence command, diff file, proposal goal or plan step. Pass body + anchor { kind, id?, label? } and taskId / proposalId / project. Author is agent; human comments come from the UI.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        proposalId: { type: 'string' },
        project: { type: 'string' },
        parentId: { type: 'string' },
        body: { type: 'string' },
        anchor: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: [...REVIEW_COMMENT_ANCHOR_KINDS] },
            id: { type: 'string' },
            label: { type: 'string' },
          },
          required: ['kind'],
        },
      },
      required: ['body', 'anchor'],
    },
  },
  {
    name: 'resolve_review_comment',
    title: 'Resolve a review comment with delta',
    description:
      'Resolve (or wontfix) a review comment. Requires resolutionNote and a delta linking the concrete change: at least one of runId, commit, evidenceAdded, checklistChanged or planStep. The resolver is recorded as agent.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        status: { type: 'string', enum: ['resolved', 'wontfix'] },
        resolutionNote: { type: 'string' },
        delta: {
          type: 'object',
          properties: {
            runId: { type: ['string', 'null'] },
            commit: { type: ['string', 'null'] },
            evidenceAdded: { type: 'boolean' },
            checklistChanged: { type: 'boolean' },
            planStep: { type: ['string', 'null'] },
          },
        },
      },
      required: ['id', 'resolutionNote', 'delta'],
    },
  },
]

export async function handleComments(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, library, stamp, store } = ctx
  switch (name) {
    case 'list_review_comments': {
      const limit = Math.min(Math.max(Number(args.limit) || 100, 1), 200)
      let comments = library.reviewComments.filter((comment) => !comment.deletedAt)
      if (typeof args.taskId === 'string' && args.taskId.trim()) {
        const ref = args.taskId.trim()
        const task = findTaskRef(library, ref)
        comments = comments.filter((comment) => comment.taskId === (task?.id ?? ref))
      }
      if (typeof args.proposalId === 'string' && args.proposalId.trim()) {
        const proposal = findProposal(library, args.proposalId.trim())
        comments = comments.filter(
          (comment) => comment.proposalId === (proposal?.id ?? args.proposalId),
        )
      }
      if (typeof args.project === 'string' && args.project.trim()) {
        const project = findProject(library, args.project.trim())
        if (!project) throw new RpcToolError(`No project matching “${args.project}”`)
        comments = comments.filter((comment) => comment.projectId === project.id)
      }
      if (typeof args.status === 'string' && args.status) {
        if (!(REVIEW_COMMENT_STATUSES as readonly string[]).includes(args.status)) {
          throw new RpcToolError(`Unknown comment status: ${args.status}`)
        }
        comments = comments.filter((comment) => comment.status === args.status)
      }
      comments = [...comments]
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .slice(0, limit)
      return text({ count: comments.length, comments })
    }

    case 'add_review_comment': {
      const body = typeof args.body === 'string' ? args.body.trim() : ''
      if (!body) throw new RpcToolError('body is required')
      const rawAnchor = args.anchor as Record<string, unknown> | undefined
      if (!rawAnchor || typeof rawAnchor !== 'object') throw new RpcToolError('anchor is required')
      if (!isReviewCommentAnchorKind(rawAnchor.kind)) {
        throw new RpcToolError(
          `anchor.kind must be one of: ${REVIEW_COMMENT_ANCHOR_KINDS.join(', ')}`,
        )
      }
      let taskId: string | null = null
      let proposalId: string | null = null
      let projectId: string | null = null
      if (typeof args.taskId === 'string' && args.taskId.trim()) {
        const task = findTaskRef(library, args.taskId.trim())
        if (!task) throw new RpcToolError(`No to-do matching “${args.taskId}”`)
        taskId = task.id
        projectId = task.projectId
        proposalId = task.proposalId
      }
      if (typeof args.proposalId === 'string' && args.proposalId.trim()) {
        const proposal = findProposal(library, args.proposalId.trim())
        if (!proposal) throw new RpcToolError(`No proposal matching “${args.proposalId}”`)
        proposalId = proposal.id
        projectId = projectId ?? proposal.projectId
      }
      if (typeof args.project === 'string' && args.project.trim()) {
        const project = findProject(library, args.project.trim())
        if (!project) throw new RpcToolError(`No project matching “${args.project}”`)
        projectId = projectId ?? project.id
      }
      if (!projectId && !taskId && !proposalId) {
        throw new RpcToolError('pass taskId, proposalId or project')
      }
      const created = createReviewComment({
        projectId,
        taskId,
        proposalId,
        parentId: typeof args.parentId === 'string' ? args.parentId : null,
        anchor: {
          kind: rawAnchor.kind,
          id: typeof rawAnchor.id === 'string' ? rawAnchor.id : '',
          label:
            typeof rawAnchor.label === 'string' && rawAnchor.label.trim()
              ? rawAnchor.label
              : rawAnchor.kind,
        },
        body,
        author: 'agent',
        at: stamp,
      })
      await store.write((lib) => ({
        ...lib,
        reviewComments: [...lib.reviewComments, created],
      }))
      return text({ ok: true, comment: created })
    }

    case 'resolve_review_comment': {
      const id = String(args.id ?? '').trim()
      if (!id) throw new RpcToolError('id is required')
      const note = typeof args.resolutionNote === 'string' ? args.resolutionNote.trim() : ''
      if (!note) throw new RpcToolError('resolutionNote is required')
      const status = args.status === 'wontfix' ? 'wontfix' : 'resolved'
      const delta = normalizeCommentDelta(args.delta)
      if (!hasCommentDelta(delta)) {
        throw new RpcToolError(
          'delta must link a concrete change: runId, commit, evidenceAdded, checklistChanged or planStep',
        )
      }
      const current = library.reviewComments.find(
        (comment) => comment.id === id && !comment.deletedAt,
      )
      if (!current) throw new RpcToolError(`No review comment with id ${id}`)
      if (current.status !== 'open') {
        throw new RpcToolError(`Review comment ${id} is already ${current.status}`)
      }
      const resolved = resolveReviewComment(current, {
        status,
        resolvedBy: 'agent',
        note,
        delta,
        at: stamp,
      })
      await store.write((lib) => ({
        ...lib,
        reviewComments: lib.reviewComments.map((comment) =>
          comment.id === id ? resolved : comment,
        ),
      }))
      return text({ ok: true, comment: resolved })
    }

    default:
      return null
  }
}
