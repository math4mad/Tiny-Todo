/** MCP tool domain: Stage 82 structured consultation requests (ask_human). */
import {
  answerConsultation,
  CONSULTATION_STATUSES,
  createConsultation,
} from '../../../src/shared/consultations'
import { createResolutionRecord } from '../../../src/shared/resolutions'
import { findProject, findProposal, findTaskRef, text } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

export const consultationsTools = [
  {
    name: 'ask_human',
    title: 'Ask a human to decide',
    description:
      'Create a structured async consultation request (Inbox, not interrupt): question + 1–4 options with tradeoffs/recommended flags, optional recommendation / riskNote / blocking flag / evidenceLinks. It appears in the Decisions queue; the human answers with an option + optional note, which writes a consult-answered ResolutionRecord and can be read back via get_consultation. Pass taskId, proposalId or project.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Project title, key or link' },
        taskId: { type: 'string', description: 'Task id or tiny-todo:// link' },
        proposalId: { type: 'string', description: 'Proposal id or title' },
        question: { type: 'string' },
        options: {
          type: 'array',
          minItems: 1,
          maxItems: 4,
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              tradeoff: { type: 'string' },
              recommended: { type: 'boolean' },
            },
            required: ['label'],
          },
        },
        recommendation: { type: 'string' },
        riskNote: { type: 'string' },
        blocking: { type: 'boolean' },
        evidenceLinks: { type: 'array', items: { type: 'string' } },
      },
      required: ['question', 'options'],
    },
  },
  {
    name: 'list_consultations',
    title: 'List consultation requests',
    description:
      'List structured consultation requests (open / answered / canceled), filtered by taskId, proposalId, project or status.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        proposalId: { type: 'string' },
        project: { type: 'string' },
        status: { type: 'string', enum: [...CONSULTATION_STATUSES] },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'get_consultation',
    title: 'Read one consultation',
    description:
      'Read one consultation request in full: question, options, recommendation, riskNote, evidenceLinks, status and answer (optionId, note, decidedAt, resolutionId). Agents poll this after ask_human to receive the human answer.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
  {
    name: 'answer_consultation',
    title: 'Answer a consultation',
    description:
      'Answer an open consultation by selecting an optionId and optional note. Writes a consult-answered ResolutionRecord and marks the consultation answered. The UI uses the same shared answer logic; a blocking consultation blocks the asking agent until answered.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        optionId: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['id', 'optionId'],
    },
  },
]

export async function handleConsultations(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, library, stamp, store } = ctx
  switch (name) {
    case 'ask_human': {
      const question = typeof args.question === 'string' ? args.question.trim() : ''
      if (!question) throw new RpcToolError('question is required')
      if (!Array.isArray(args.options) || args.options.length < 1) {
        throw new RpcToolError('options must contain 1–4 items')
      }
      if (args.options.length > 4) {
        throw new RpcToolError('options must contain 1–4 items')
      }
      const options = args.options.map((raw, index) => {
        if (!raw || typeof raw !== 'object') {
          throw new RpcToolError(`options[${index}] must be an object`)
        }
        const item = raw as Record<string, unknown>
        const label = typeof item.label === 'string' ? item.label.trim() : ''
        if (!label) throw new RpcToolError(`options[${index}].label is required`)
        return {
          label,
          tradeoff: typeof item.tradeoff === 'string' ? item.tradeoff : '',
          recommended: item.recommended === true,
        }
      })
      let projectId: string | null = null
      let taskId: string | null = null
      let proposalId: string | null = null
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
      const evidenceLinks = Array.isArray(args.evidenceLinks)
        ? args.evidenceLinks.filter((item): item is string => typeof item === 'string')
        : []
      const created = createConsultation({
        projectId,
        taskId,
        proposalId,
        question,
        options,
        recommendation: typeof args.recommendation === 'string' ? args.recommendation : '',
        riskNote: typeof args.riskNote === 'string' ? args.riskNote : '',
        blocking: args.blocking === true,
        evidenceLinks,
        at: stamp,
      })
      if (created.options.length === 0) throw new RpcToolError('at least one valid option is required')
      await store.write((lib) => ({
        ...lib,
        consultations: [...lib.consultations, created],
      }))
      return text({ ok: true, consultation: created })
    }

    case 'list_consultations': {
      const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200)
      let consultations = library.consultations.filter((item) => !item.deletedAt)
      if (typeof args.taskId === 'string' && args.taskId.trim()) {
        const ref = args.taskId.trim()
        const task = findTaskRef(library, ref)
        consultations = consultations.filter((item) => item.taskId === (task?.id ?? ref))
      }
      if (typeof args.proposalId === 'string' && args.proposalId.trim()) {
        const proposal = findProposal(library, args.proposalId.trim())
        consultations = consultations.filter(
          (item) => item.proposalId === (proposal?.id ?? args.proposalId),
        )
      }
      if (typeof args.project === 'string' && args.project.trim()) {
        const project = findProject(library, args.project.trim())
        if (!project) throw new RpcToolError(`No project matching “${args.project}”`)
        consultations = consultations.filter((item) => item.projectId === project.id)
      }
      if (typeof args.status === 'string' && args.status) {
        if (!(CONSULTATION_STATUSES as readonly string[]).includes(args.status)) {
          throw new RpcToolError(`Unknown consultation status: ${args.status}`)
        }
        consultations = consultations.filter((item) => item.status === args.status)
      }
      consultations = [...consultations]
        .sort(
          (a, b) =>
            b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
        )
        .slice(0, limit)
      return text({ count: consultations.length, consultations })
    }

    case 'get_consultation': {
      const id = String(args.id ?? '').trim()
      if (!id) throw new RpcToolError('id is required')
      const consultation = library.consultations.find(
        (item) => item.id === id && !item.deletedAt,
      )
      if (!consultation) throw new RpcToolError(`No consultation with id ${id}`)
      return text({ consultation })
    }

    case 'answer_consultation': {
      const id = String(args.id ?? '').trim()
      const optionId = String(args.optionId ?? '').trim()
      if (!id) throw new RpcToolError('id is required')
      if (!optionId) throw new RpcToolError('optionId is required')
      const current = library.consultations.find(
        (item) => item.id === id && !item.deletedAt,
      )
      if (!current) throw new RpcToolError(`No consultation with id ${id}`)
      if (current.status !== 'open') {
        throw new RpcToolError(`Consultation ${id} is already ${current.status}`)
      }
      const option = current.options.find((item) => item.id === optionId)
      if (!option) throw new RpcToolError(`No option ${optionId} in consultation ${id}`)
      const note = typeof args.note === 'string' ? args.note.trim() : ''
      const resolution = createResolutionRecord({
        kind: 'consult-answered',
        projectId: current.projectId,
        taskId: current.taskId,
        proposalId: current.proposalId,
        note: note ? `${option.label} — ${note}` : option.label,
        at: stamp,
      })
      const answered = answerConsultation(current, {
        optionId,
        note,
        at: stamp,
        resolutionId: resolution.id,
      })
      if (!answered) throw new RpcToolError(`Consultation ${id} cannot be answered`)
      await store.write((lib) => ({
        ...lib,
        consultations: lib.consultations.map((item) =>
          item.id === id ? answered : item,
        ),
        resolutions: [...lib.resolutions, resolution],
      }))
      return text({ ok: true, consultation: answered, resolution })
    }

    default:
      return null
  }
}
