// Stage 77 — 人类信箱 P1：决议记录（Resolution Record）的构造与读取辅助。
import {
  createId,
  type ResolutionDecision,
  type ResolutionGrade,
  type ResolutionKind,
  type ResolutionRecord,
  type RunVerification,
} from './types'

export interface ResolutionInput {
  id?: string
  kind: ResolutionKind
  projectId?: string | null
  taskId?: string | null
  proposalId?: string | null
  runId?: string | null
  grade?: ResolutionGrade | null
  evidence?: RunVerification | null
  decision?: ResolutionDecision
  note?: string
  /** ISO timestamp (usually the reducer's `nowIso()`) */
  at: string
}

export function decisionForKind(kind: ResolutionKind): ResolutionDecision {
  if (kind === 'review-return') return 'returned'
  if (kind === 'proposal-close') return 'closed'
  return 'accepted'
}

/** 新建一条决议记录；只拷贝证据元数据，不复制正文。 */
export function createResolutionRecord(input: ResolutionInput): ResolutionRecord {
  return {
    id: input.id ?? createId('resolution'),
    kind: input.kind,
    projectId: input.projectId ?? null,
    taskId: input.taskId ?? null,
    proposalId: input.proposalId ?? null,
    runId: input.runId ?? null,
    grade: input.grade ?? null,
    evidence: input.evidence ? structuredCloneSafe(input.evidence) : null,
    decision: input.decision ?? decisionForKind(input.kind),
    note: (input.note ?? '').trim(),
    decidedBy: 'human',
    decidedAt: input.at,
    createdAt: input.at,
    updatedAt: input.at,
    deletedAt: null,
  }
}

function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** 某张卡片的决议记录，按决定时间从旧到新（时间线阅读顺序）。 */
export function resolutionsForTask(
  records: ResolutionRecord[],
  taskId: string,
): ResolutionRecord[] {
  return records
    .filter((record) => !record.deletedAt && record.taskId === taskId)
    .sort(
      (a, b) =>
        a.decidedAt.localeCompare(b.decidedAt) || a.id.localeCompare(b.id),
    )
}

/** 某个提案的收尾记录，按决定时间从旧到新。 */
export function resolutionsForProposal(
  records: ResolutionRecord[],
  proposalId: string,
): ResolutionRecord[] {
  return records
    .filter((record) => !record.deletedAt && record.proposalId === proposalId)
    .sort(
      (a, b) =>
        a.decidedAt.localeCompare(b.decidedAt) || a.id.localeCompare(b.id),
    )
}
