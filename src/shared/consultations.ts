// Stage 82 — P1.5 structured consultation requests (async ask-human packets).
import {
  createId,
  type Consultation,
  type ConsultationAnswer,
  type ConsultationOption,
  type ConsultationStatus,
} from './types'

export const CONSULTATION_STATUSES: readonly ConsultationStatus[] = [
  'open',
  'answered',
  'canceled',
]

export const CONSULTATION_LIMITS = {
  question: 500,
  optionLabel: 120,
  tradeoff: 300,
  options: 4,
  recommendation: 500,
  riskNote: 500,
  note: 2000,
  evidenceLinks: 5,
  evidenceLink: 500,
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

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function nullableId(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function iso(value: unknown, fallback: string): string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : fallback
}

export function isConsultationStatus(value: unknown): value is ConsultationStatus {
  return typeof value === 'string' && (CONSULTATION_STATUSES as readonly string[]).includes(value)
}

export function normalizeConsultationOption(raw: unknown, index: number): ConsultationOption | null {
  if (!isRecord(raw)) return null
  const label = str(raw.label, CONSULTATION_LIMITS.optionLabel)
  if (!label) return null
  return {
    id: str(raw.id, 80) || `opt-${index + 1}`,
    label,
    tradeoff: str(raw.tradeoff, CONSULTATION_LIMITS.tradeoff),
    recommended: raw.recommended === true,
  }
}

function normalizeEvidenceLinks(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const link = str(item, CONSULTATION_LIMITS.evidenceLink)
    if (!link || seen.has(link)) continue
    seen.add(link)
    out.push(link)
    if (out.length >= CONSULTATION_LIMITS.evidenceLinks) break
  }
  return out
}

function normalizeAnswer(raw: unknown): ConsultationAnswer | null {
  if (!isRecord(raw)) return null
  const optionId = str(raw.optionId, 80)
  if (!optionId) return null
  return {
    optionId,
    note: text(raw.note, CONSULTATION_LIMITS.note),
    decidedAt: iso(raw.decidedAt, new Date(0).toISOString()),
  }
}

export function normalizeConsultation(raw: unknown, index = 0): Consultation {
  const record = isRecord(raw) ? raw : {}
  const rawOptions = Array.isArray(record.options) ? record.options : []
  const options: ConsultationOption[] = []
  for (let i = 0; i < rawOptions.length; i += 1) {
    const option = normalizeConsultationOption(rawOptions[i], i)
    if (option) options.push(option)
    if (options.length >= CONSULTATION_LIMITS.options) break
  }
  const status: ConsultationStatus = isConsultationStatus(record.status)
    ? record.status
    : 'open'
  const createdAt = iso(record.createdAt, new Date(0).toISOString())
  const answer = status === 'answered' ? normalizeAnswer(record.answer) : null
  const normalizedStatus: ConsultationStatus = status === 'answered' && !answer ? 'open' : status
  return {
    id: str(record.id, 120) || `consult-${index + 1}`,
    projectId: nullableId(record.projectId),
    taskId: nullableId(record.taskId),
    proposalId: nullableId(record.proposalId),
    question: str(record.question, CONSULTATION_LIMITS.question),
    options,
    recommendation: str(record.recommendation, CONSULTATION_LIMITS.recommendation),
    riskNote: str(record.riskNote, CONSULTATION_LIMITS.riskNote),
    blocking: record.blocking === true,
    evidenceLinks: normalizeEvidenceLinks(record.evidenceLinks),
    status: normalizedStatus,
    answer: normalizedStatus === 'answered' ? answer : null,
    resolutionId: nullableId(record.resolutionId),
    createdAt,
    updatedAt: iso(record.updatedAt, createdAt),
    deletedAt: nullableId(record.deletedAt),
  }
}

export interface CreateConsultationInput {
  id?: string
  projectId?: string | null
  taskId?: string | null
  proposalId?: string | null
  question: string
  options: { id?: string; label: string; tradeoff?: string; recommended?: boolean }[]
  recommendation?: string
  riskNote?: string
  blocking?: boolean
  evidenceLinks?: string[]
  at: string
}

export function createConsultation(input: CreateConsultationInput): Consultation {
  const options: ConsultationOption[] = input.options
    .slice(0, CONSULTATION_LIMITS.options)
    .map((option) => ({
      id: str(option.id, 80) || createId('opt'),
      label: str(option.label, CONSULTATION_LIMITS.optionLabel),
      tradeoff: str(option.tradeoff, CONSULTATION_LIMITS.tradeoff),
      recommended: option.recommended === true,
    }))
    .filter((option) => option.label.length > 0)
  return {
    id: input.id ?? createId('consult'),
    projectId: input.projectId ?? null,
    taskId: input.taskId ?? null,
    proposalId: input.proposalId ?? null,
    question: str(input.question, CONSULTATION_LIMITS.question),
    options,
    recommendation: str(input.recommendation, CONSULTATION_LIMITS.recommendation),
    riskNote: str(input.riskNote, CONSULTATION_LIMITS.riskNote),
    blocking: input.blocking === true,
    evidenceLinks: normalizeEvidenceLinks(input.evidenceLinks),
    status: 'open',
    answer: null,
    resolutionId: null,
    createdAt: input.at,
    updatedAt: input.at,
    deletedAt: null,
  }
}

export function answerConsultation(
  consultation: Consultation,
  input: { optionId: string; note?: string; at: string; resolutionId?: string | null },
): Consultation | null {
  if (consultation.status !== 'open' || consultation.deletedAt) return null
  const option = consultation.options.find((item) => item.id === input.optionId)
  if (!option) return null
  return {
    ...consultation,
    status: 'answered',
    answer: {
      optionId: option.id,
      note: text(input.note, CONSULTATION_LIMITS.note),
      decidedAt: input.at,
    },
    resolutionId: input.resolutionId ?? null,
    updatedAt: input.at,
  }
}
