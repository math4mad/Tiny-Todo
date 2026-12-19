// Stage 81 — M6 anchored review comments: shared validation/creation/resolve.
import {
  createId,
  type ReviewComment,
  type ReviewCommentAnchor,
  type ReviewCommentAnchorKind,
  type ReviewCommentDelta,
  type ReviewCommentResolution,
  type ReviewCommentStatus,
} from './types'

export const REVIEW_COMMENT_ANCHOR_KINDS: readonly ReviewCommentAnchorKind[] = [
  'checklist-item',
  'task-notes',
  'run-evidence',
  'evidence-command',
  'diff-file',
  'proposal-goal',
  'plan-step',
]

export const REVIEW_COMMENT_STATUSES: readonly ReviewCommentStatus[] = [
  'open',
  'resolved',
  'wontfix',
]

export const REVIEW_COMMENT_LIMITS = {
  body: 4000,
  note: 2000,
  label: 200,
  anchorId: 300,
} as const

type AnyRecord = Record<string, unknown>

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown, max: number): string {
  return typeof value === 'string'
    ? value.replace(/\s+/g, ' ').trim().slice(0, max)
    : ''
}

function bodyText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function nullableId(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function iso(value: unknown, fallback: string): string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : fallback
}

export function isReviewCommentAnchorKind(value: unknown): value is ReviewCommentAnchorKind {
  return typeof value === 'string' && (REVIEW_COMMENT_ANCHOR_KINDS as readonly string[]).includes(value)
}

export function normalizeReviewCommentAnchor(raw: unknown): ReviewCommentAnchor {
  if (!isRecord(raw)) {
    return { kind: 'task-notes', id: '', label: '' }
  }
  const kind = isReviewCommentAnchorKind(raw.kind) ? raw.kind : 'task-notes'
  return {
    kind,
    id: str(raw.id, REVIEW_COMMENT_LIMITS.anchorId),
    label: str(raw.label, REVIEW_COMMENT_LIMITS.label),
  }
}

export function emptyCommentDelta(): ReviewCommentDelta {
  return {
    runId: null,
    commit: null,
    evidenceAdded: false,
    checklistChanged: false,
    planStep: null,
  }
}

export function normalizeCommentDelta(raw: unknown): ReviewCommentDelta {
  if (!isRecord(raw)) return emptyCommentDelta()
  return {
    runId: nullableId(raw.runId),
    commit: nullableId(raw.commit),
    evidenceAdded: raw.evidenceAdded === true,
    checklistChanged: raw.checklistChanged === true,
    planStep: str(raw.planStep, 200) || null,
  }
}

export function hasCommentDelta(delta: ReviewCommentDelta): boolean {
  return Boolean(
    delta.runId ||
      delta.commit ||
      delta.evidenceAdded ||
      delta.checklistChanged ||
      delta.planStep,
  )
}

export function normalizeReviewCommentResolution(raw: unknown): ReviewCommentResolution | null {
  if (!isRecord(raw)) return null
  const resolvedAt = iso(raw.resolvedAt, new Date(0).toISOString())
  return {
    resolvedBy: raw.resolvedBy === 'human' ? 'human' : 'agent',
    note: bodyText(raw.note, REVIEW_COMMENT_LIMITS.note),
    delta: normalizeCommentDelta(raw.delta),
    resolvedAt,
  }
}

export function normalizeReviewComment(raw: unknown, index = 0): ReviewComment {
  const record = isRecord(raw) ? raw : {}
  const status: ReviewCommentStatus =
    record.status === 'resolved' || record.status === 'wontfix' || record.status === 'open'
      ? record.status
      : 'open'
  const now = new Date(0).toISOString()
  const comment: ReviewComment = {
    id: str(record.id, 120) || `comment-${index + 1}`,
    projectId: nullableId(record.projectId),
    taskId: nullableId(record.taskId),
    proposalId: nullableId(record.proposalId),
    parentId: nullableId(record.parentId),
    anchor: normalizeReviewCommentAnchor(record.anchor),
    body: bodyText(record.body, REVIEW_COMMENT_LIMITS.body),
    status,
    author: record.author === 'agent' ? 'agent' : 'human',
    resolution: normalizeReviewCommentResolution(record.resolution),
    createdAt: iso(record.createdAt, now),
    updatedAt: iso(record.updatedAt, iso(record.createdAt, now)),
    deletedAt: nullableId(record.deletedAt),
  }
  if (comment.status !== 'open' && !comment.resolution) {
    comment.status = 'open'
  }
  return comment
}

export interface CreateReviewCommentInput {
  id?: string
  projectId?: string | null
  taskId?: string | null
  proposalId?: string | null
  parentId?: string | null
  anchor: ReviewCommentAnchor
  body: string
  author?: 'human' | 'agent'
  at: string
}

export function createReviewComment(input: CreateReviewCommentInput): ReviewComment {
  const anchor = normalizeReviewCommentAnchor(input.anchor)
  return {
    id: input.id ?? createId('comment'),
    projectId: input.projectId ?? null,
    taskId: input.taskId ?? null,
    proposalId: input.proposalId ?? null,
    parentId: input.parentId ?? null,
    anchor,
    body: bodyText(input.body, REVIEW_COMMENT_LIMITS.body),
    status: 'open',
    author: input.author === 'agent' ? 'agent' : 'human',
    resolution: null,
    createdAt: input.at,
    updatedAt: input.at,
    deletedAt: null,
  }
}

export function resolveReviewComment(
  comment: ReviewComment,
  input: {
    status?: 'resolved' | 'wontfix'
    resolvedBy: 'human' | 'agent'
    note: string
    delta: ReviewCommentDelta
    at: string
  },
): ReviewComment {
  return {
    ...comment,
    status: input.status ?? 'resolved',
    resolution: {
      resolvedBy: input.resolvedBy,
      note: bodyText(input.note, REVIEW_COMMENT_LIMITS.note),
      delta: normalizeCommentDelta(input.delta),
      resolvedAt: input.at,
    },
    updatedAt: input.at,
  }
}

export function commentsForTask(records: ReviewComment[], taskId: string): ReviewComment[] {
  return records
    .filter((comment) => !comment.deletedAt && comment.taskId === taskId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

export function commentsForProposal(
  records: ReviewComment[],
  proposalId: string,
): ReviewComment[] {
  return records
    .filter(
      (comment) =>
        !comment.deletedAt &&
        (comment.proposalId === proposalId || comment.taskId === null),
    )
    .filter((comment) => comment.proposalId === proposalId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

export function openCommentCount(records: ReviewComment[], taskId?: string | null, proposalId?: string | null): number {
  return records.filter(
    (comment) =>
      !comment.deletedAt &&
      comment.status === 'open' &&
      (taskId ? comment.taskId === taskId : true) &&
      (proposalId ? comment.proposalId === proposalId : true),
  ).length
}
