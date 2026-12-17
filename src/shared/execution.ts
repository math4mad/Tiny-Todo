// Stage 40 — one execution model for the pi seat.
//
// The pi seat is a local CLI (its own tools, its own session). These helpers
// answer the shared questions — can a run start now, what may it touch, where
// does the answer land, what happens after a crash — with no React and no I/O.
import type { AgentErrorCode, AgentRun, RunStatus } from './types'
import type { SeatId } from './seats'

/** The backend the app hands work to. */
export type ExecutionBackendId = 'pi'

export interface ExecutionCapabilities {
  streaming: boolean
  permissions: boolean
  sessionResume: boolean
  modelSelection: boolean
  tools: boolean
}

export interface ExecutionBackend {
  id: ExecutionBackendId
  label: string
  sink: 'run-row'
  capabilities: ExecutionCapabilities
}

export const EXECUTION_BACKENDS: Record<ExecutionBackendId, ExecutionBackend> = {
  pi: {
    id: 'pi',
    label: 'pi',
    sink: 'run-row',
    capabilities: { streaming: true, permissions: true, sessionResume: true, modelSelection: true, tools: true },
  },
}

export function executionBackend(id: ExecutionBackendId): ExecutionBackend {
  return EXECUTION_BACKENDS[id]
}

export type ApprovalMode = 'read' | 'confirm' | 'trust'

export interface ApprovalGuard {
  mode: ApprovalMode
  enforced: boolean
}

export interface ConcurrencyGuard {
  singleFlightPerTask: boolean
  maxPerProject: number
  queueLimit: number
}

export interface RecoveryGuard {
  resumeSession: boolean
  markInterruptedOnRestart: boolean
}

export interface Guardrails {
  backend: ExecutionBackendId
  approval: ApprovalGuard
  concurrency: ConcurrencyGuard
  recovery: RecoveryGuard
}

export interface GuardrailInput {
  backend: ExecutionBackendId
  /** global seat policy */
  approval?: Partial<Record<SeatId, ApprovalMode>>
  /** Stage 35 per-project overrides */
  projectPolicies?: Record<string, Partial<Record<SeatId, ApprovalMode>>>
  /** Stage 56 — 统一项目策略（优先级最高，改一次全项目生效） */
  projectPolicy?: Record<string, { approval?: ApprovalMode; verification?: string }>
  projectId?: string | null
  /** Stage 39 — how many cards may queue up per project */
  queueLimit?: number
}

export const DEFAULT_QUEUE_LIMIT = 5

export function guardrailsFor(input: GuardrailInput): Guardrails {
  const backend = executionBackend(input.backend)
  const seat: SeatId = input.backend
  const local = input.projectId ? input.projectPolicies?.[input.projectId]?.[seat] : undefined
  const unified = input.projectId ? input.projectPolicy?.[input.projectId]?.approval : undefined
  const mode: ApprovalMode = unified ?? local ?? input.approval?.[seat] ?? 'confirm'
  return {
    backend: input.backend,
    approval: { mode, enforced: backend.capabilities.permissions },
    concurrency: {
      singleFlightPerTask: true,
      maxPerProject: 1,
      queueLimit: input.queueLimit ?? DEFAULT_QUEUE_LIMIT,
    },
    recovery: {
      resumeSession: backend.capabilities.sessionResume,
      markInterruptedOnRestart: true,
    },
  }
}

/* ── readiness ───────────────────────────────────────────────────────────── */

export type ExecutionBlocker =
  | AgentErrorCode
  | 'NO_LOCAL_REPO'
  | 'NO_BINDING'
  | 'NO_SEAT'
  | 'DESKTOP_ONLY'

/* ── lifecycle ───────────────────────────────────────────────────────────── */

export type RunPhase = 'queued' | 'running' | 'ok' | 'error' | 'canceled'

export function runPhase(status: RunStatus | 'queued'): RunPhase {
  return status
}

export function isTerminal(phase: RunPhase): boolean {
  return phase === 'ok' || phase === 'error' || phase === 'canceled'
}

export function interruptedPatch(now: string): Pick<AgentRun, 'status' | 'error' | 'finishedAt'> {
  return { status: 'error', error: 'interrupted (app restarted)', finishedAt: now }
}

export const SEAT_RUN_TIMEOUT_MS = 15 * 60_000
export const SEAT_RUN_STALE_MS = SEAT_RUN_TIMEOUT_MS + 2 * 60_000

export function isStaleRunning(run: Pick<AgentRun, 'status' | 'deletedAt'> | null | undefined): boolean {
  return Boolean(run && !run.deletedAt && run.status === 'running')
}

/* ── the decision ────────────────────────────────────────────────────────── */

export interface ExecutionCandidate {
  taskRunning: boolean
  taskQueued: boolean
  projectRunning: number
  projectQueued: number
  blocker?: ExecutionBlocker | null
}

export type ExecutionDecision =
  | { kind: 'start' }
  | { kind: 'queue'; position: number }
  | { kind: 'drop'; reason: 'QUEUE_FULL' }
  | { kind: 'skip'; reason: 'ALREADY_RUNNING' | 'ALREADY_QUEUED' }
  | { kind: 'block'; reason: ExecutionBlocker }

export function decideExecution(
  candidate: ExecutionCandidate,
  guardrails: Guardrails,
): ExecutionDecision {
  if (candidate.blocker) return { kind: 'block', reason: candidate.blocker }
  if (candidate.taskRunning) return { kind: 'skip', reason: 'ALREADY_RUNNING' }
  if (candidate.taskQueued) return { kind: 'skip', reason: 'ALREADY_QUEUED' }
  if (candidate.projectRunning >= guardrails.concurrency.maxPerProject) {
    if (candidate.projectQueued >= guardrails.concurrency.queueLimit) {
      return { kind: 'drop', reason: 'QUEUE_FULL' }
    }
    return { kind: 'queue', position: candidate.projectQueued + 1 }
  }
  return { kind: 'start' }
}

export function decideAutopilotDrop(
  candidate: ExecutionCandidate,
  guardrails: Guardrails,
): 'start' | 'queue' | 'drop' | 'skip' {
  const decision = decideExecution(candidate, guardrails)
  switch (decision.kind) {
    case 'start':
      return 'start'
    case 'queue':
      return 'queue'
    case 'drop':
      return 'drop'
    default:
      return 'skip'
  }
}

export function blockedOutcome(reason: ExecutionBlocker): { status: RunStatus; errorCode: AgentErrorCode | null; error: string } {
  const isAgentCode = /^[A-Z_]+$/.test(reason) && reason !== 'NO_LOCAL_REPO' && reason !== 'NO_BINDING' && reason !== 'NO_SEAT' && reason !== 'DESKTOP_ONLY'
  return {
    status: 'error',
    errorCode: isAgentCode ? (reason as AgentErrorCode) : 'INTERNAL',
    error: reason,
  }
}
