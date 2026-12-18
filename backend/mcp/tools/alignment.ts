/** MCP tool domain: six-step alignment artifacts (stage ①, read-only). */
import { alignmentReport, type AlignmentArtifactRef } from '../../../src/shared/alignment'
import { alignmentTask, proposalTasks } from '../../../src/shared/proposals'
import type { Task } from '../../../src/shared/types'
import { memoUri, taskUri } from '../../../src/shared/uri'
import { findProposal, findTaskRef, text } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

function withUri(ref: AlignmentArtifactRef) {
  return { ...ref, uri: memoUri(ref.memoId) }
}

export const alignmentTools = [
  {
    name: 'get_alignment',
    title: 'Read alignment artifacts',
    description:
      'Read the stage ① (/grill-with-docs) alignment artifacts — pinned GLOSSARY, ADR and Open Questions memos — and report whether stage ② can start. Pass `task` (id or tiny-todo:// link) or `proposal` (finds the stage ① card). Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'Stage ① to-do id or tiny-todo:// link' },
        proposal: { type: 'string', description: 'Proposal id or title; resolves its stage ① card' },
      },
    },
  },
]

/** Dispatch the alignment tool; returns null when `name` belongs to another domain. */
export async function handleAlignment(ctx: ToolCallContext): Promise<Json | null> {
  if (ctx.name !== 'get_alignment') return null
  const { library, args } = ctx
  const taskRef = typeof args.task === 'string' ? args.task.trim() : ''
  const proposalRef = typeof args.proposal === 'string' ? args.proposal.trim() : ''
  if (!taskRef && !proposalRef) {
    throw new RpcToolError('pass task (id or tiny-todo:// link) or proposal')
  }

  let task: Task | undefined
  if (taskRef) {
    task = findTaskRef(library, taskRef)
    if (!task) throw new RpcToolError(`No to-do matching “${taskRef}”`)
  } else {
    const proposal = findProposal(library, proposalRef)
    if (!proposal) throw new RpcToolError(`No proposal matching “${proposalRef}”`)
    task = alignmentTask(proposalTasks(library, proposal.id)) ?? undefined
    if (!task) {
      throw new RpcToolError(`No stage ① alignment card in proposal ${proposal.id}`)
    }
  }

  const report = alignmentReport(task, library.memos)
  const project = task.projectId
    ? library.projects.find((item) => item.id === task.projectId && !item.deletedAt)
    : undefined

  return text({
    task: { id: task.id, title: task.title, uri: taskUri(project ?? null, task.id) },
    ready: report.ready,
    missing: report.missing,
    blockingQuestions: report.blockingQuestions,
    artifacts: {
      glossary: report.artifacts.glossary.map(withUri),
      adr: report.artifacts.adr.map(withUri),
      openQuestions: report.artifacts.openQuestions.map(withUri),
    },
    glossary: report.glossary,
    decisions: report.decisions,
    openQuestions: report.openQuestions,
  })
}
