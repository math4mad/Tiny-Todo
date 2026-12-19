// Stage 80 — M9 run self-report (state / intent / next risks) normalization.
import type { RunProgress, RunProgressState } from './types'

export const RUN_PROGRESS_STATES: readonly RunProgressState[] = [
  'exploring',
  'editing',
  'testing',
  'blocked',
  'finishing',
]

export const RUN_PROGRESS_LIMITS = {
  doing: 200,
  intent: 300,
  risks: 5,
  risk: 200,
} as const

export function isRunProgressState(value: unknown): value is RunProgressState {
  return typeof value === 'string' && (RUN_PROGRESS_STATES as readonly string[]).includes(value)
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function iso(value: unknown, fallback: string): string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : fallback
}

/** Normalize raw progress input; returns undefined when no valid state is present. */
export function normalizeRunProgress(
  raw: unknown,
  fallbackUpdatedAt = new Date().toISOString(),
): RunProgress | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const record = raw as Record<string, unknown>
  if (!isRunProgressState(record.state)) return undefined
  const rawRisks = Array.isArray(record.nextRisks) ? record.nextRisks : []
  const seen = new Set<string>()
  const nextRisks: string[] = []
  for (const item of rawRisks) {
    const label = text(item, RUN_PROGRESS_LIMITS.risk)
    if (!label || seen.has(label)) continue
    seen.add(label)
    nextRisks.push(label)
    if (nextRisks.length >= RUN_PROGRESS_LIMITS.risks) break
  }
  return {
    state: record.state,
    doing: text(record.doing, RUN_PROGRESS_LIMITS.doing),
    intent: text(record.intent, RUN_PROGRESS_LIMITS.intent),
    nextRisks,
    updatedAt: iso(record.updatedAt, fallbackUpdatedAt),
  }
}
