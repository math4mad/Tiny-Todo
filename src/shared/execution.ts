// Stage 40 — one execution model for every backend that can run work.
//
// Five backends coexist: the `pi` seat, `opencode` over ACP, TRAECLI, the
// ChatRoom A2A service and the model gateway. They differ in transport, but the
// *questions* the app asks about them are the same:
//
//   can this run start now?      → concurrency / single-flight
//   may it touch the folder?     → approval (read / confirm / trust)
//   may it spend money?          → billing policy
//   where does the answer land?  → chat message, run row, link content
//   what happens after a crash?  → recovery
//
// This module is those questions, in one place, with no React and no I/O, so
// the page (autopilot, dispatch) and the backend (seats, agents) can all answer
// them the same way. Anything backend-specific (argv, JSONL, HTTP) stays in its
// own module; only the policy and the lifecycle are shared.
import type {
  AgentErrorCode,
  AgentModel,
  AgentProfile,
  AgentProvider,
  AgentRun,
  BillingPolicy,
  RunStatus,
} from './types'
import { isTaskAllowedForBilling, isTaskAllowedForRole } from './types'

/** The backends the app can hand work to. */
export type ExecutionBackendId = 'pi' | 'opencode' | 'trae' | 'agent' | 'chatroom' | 'model'

/**
 * What a backend can do. The UI reads this instead of hard-coding "seats
 * stream, agents do not": a new backend declares its shape and the callers
 * adapt.
 */
export interface ExecutionCapabilities {
  /** token-level output as it is produced */
  streaming: boolean
  /** can ask the human before a tool runs (and be answered) */
  permissions: boolean
  /** a conversation survives a restart / the next prompt */
  sessionResume: boolean
  /** the model (or agent) can be chosen per run */
  modelSelection: boolean
  /** the backend has its own tools and edits the folder */
  tools: boolean
}

export interface ExecutionBackend {
  id: ExecutionBackendId
  /** short human label for logs and toasts */
  label: string
  /** where a finished run's answer is written */
  sink: 'chat' | 'run-row' | 'link'
  capabilities: ExecutionCapabilities
}

export const EXECUTION_BACKENDS: Record<ExecutionBackendId, ExecutionBackend> = {
  pi: {
    id: 'pi',
    label: 'pi',
    sink: 'chat',
    capabilities: { streaming: true, permissions: true, sessionResume: true, modelSelection: true, tools: true },
  },
  opencode: {
    id: 'opencode',
    label: 'opencode',
    sink: 'chat',
    capabilities: { streaming: true, permissions: true, sessionResume: true, modelSelection: true, tools: true },
  },
  trae: {
    id: 'trae',
    label: 'Trae CLI',
    sink: 'chat',
    capabilities: { streaming: false, permissions: false, sessionResume: true, modelSelection: false, tools: true },
  },
  agent: {
    id: 'agent',
    label: 'Agent',
    sink: 'run-row',
    capabilities: { streaming: false, permissions: false, sessionResume: false, modelSelection: true, tools: false },
  },
  chatroom: {
    id: 'chatroom',
    label: 'ChatRoom',
    sink: 'chat',
    capabilities: { streaming: false, permissions: false, sessionResume: false, modelSelection: false, tools: false },
  },
  model: {
    id: 'model',
    label: 'Model',
    sink: 'run-row',
    capabilities: { streaming: false, permissions: false, sessionResume: false, modelSelection: true, tools: false },
  },
}

export function executionBackend(id: ExecutionBackendId): ExecutionBackend {
  return EXECUTION_BACKENDS[id]
}

/** How much an execution may do on its own — `SeatPolicy` is the seat flavour. */
export type ApprovalMode = 'read' | 'confirm' | 'trust'

export interface ApprovalGuard {
  mode: ApprovalMode
  /**
   * `false` when the backend has no way to ask: the mode is then advisory and
   * the guard is *not* quietly downgraded to `trust` (a silent widening of
   * permissions is exactly what this abstraction exists to prevent).
   */
  enforced: boolean
}

export interface ConcurrencyGuard {
  /** one run per to-do, whatever the project is doing */
  singleFlightPerTask: boolean
  /** how many runs this backend may have in flight for one project */
  maxPerProject: number
  /** cards that may wait behind a project's running run before new ones are refused */
  queueLimit: number
}

export interface RecoveryGuard {
  /** the next prompt resumes the recorded session */
  resumeSession: boolean
  /** a `running` row found at boot is a lie: mark it interrupted */
  markInterruptedOnRestart: boolean
}

export interface Guardrails {
  backend: ExecutionBackendId
  approval: ApprovalGuard
  billing: BillingPolicy
  concurrency: ConcurrencyGuard
  recovery: RecoveryGuard
}

export interface GuardrailInput {
  backend: ExecutionBackendId
  /** global seat policy (seats only) */
  approval?: Partial<Record<'pi' | 'opencode', ApprovalMode>>
  /** Stage 35 per-project overrides */
  projectPolicies?: Record<string, Partial<Record<'pi' | 'opencode', ApprovalMode>>>
  /** Stage 56 — 统一项目策略（优先级最高，改一次全项目生效） */
  projectPolicy?: Record<string, { approval?: ApprovalMode; verification?: string }>
  projectId?: string | null
  billingPolicy?: BillingPolicy
  /** Stage 39 — how many cards may queue up per project */
  queueLimit?: number
}

/** Stage 39's default: five waiting cards per project. */
export const DEFAULT_QUEUE_LIMIT = 5

/**
 * Resolve the guardrails for one backend in one project.
 *
 * Seats read the approval policy (project override → global → `confirm`);
 * every other backend has no gate, so approval is reported as advisory. Billing
 * only means something for a model call, but it is carried for all of them so a
 * caller never has to special-case "is this a paid thing".
 */
export function guardrailsFor(input: GuardrailInput): Guardrails {
  const backend = executionBackend(input.backend)
  const seat = input.backend === 'pi' || input.backend === 'opencode' ? input.backend : null
  const local = seat && input.projectId ? input.projectPolicies?.[input.projectId]?.[seat] : undefined
  const unified = seat && input.projectId ? input.projectPolicy?.[input.projectId]?.approval : undefined
  const mode: ApprovalMode = seat ? (unified ?? local ?? input.approval?.[seat] ?? 'confirm') : 'trust'
  return {
    backend: input.backend,
    approval: { mode, enforced: backend.capabilities.permissions },
    billing: input.billingPolicy ?? 'any',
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

/** Everything that can stop a run before it is started. */
export type ExecutionBlocker =
  | AgentErrorCode
  | 'NO_LOCAL_REPO'
  | 'NO_BINDING'
  | 'NO_SEAT'
  | 'DESKTOP_ONLY'

/**
 * Why an agent run cannot start: role/task mismatch, missing model or provider,
 * or a paid model under a strict policy. Same precedence as the configuration
 * panel (report the first blocking reason).
 */
export function agentBlocker(
  agent: AgentProfile,
  model: AgentModel | null,
  provider: AgentProvider | null,
  policy: BillingPolicy = 'any',
): AgentErrorCode | null {
  if (!isTaskAllowedForRole(agent.role, agent.taskType)) return 'ROLE_TASK_NOT_ALLOWED'
  if (!model) return 'NO_MODEL_BOUND'
  if (!model.enabled) return 'MODEL_DISABLED'
  if (!provider) return 'PROVIDER_MISSING'
  if (!isTaskAllowedForBilling(model.billing, agent.taskType, policy)) return 'PAID_MODEL_NOT_ALLOWED_FOR_TASK'
  return null
}

/* ── lifecycle ───────────────────────────────────────────────────────────── */

/** What the UI shows for a run, in the order it can happen. */
export type RunPhase = 'queued' | 'running' | 'ok' | 'error' | 'canceled'

export function runPhase(status: RunStatus | 'queued'): RunPhase {
  return status
}

export function isTerminal(phase: RunPhase): boolean {
  return phase === 'ok' || phase === 'error' || phase === 'canceled'
}

/**
 * Stage 39 recovery — a run cannot survive the page reloading (its event
 * listener is gone), so a `running` row found at boot is marked interrupted
 * instead of blocking that card's autopilot forever.
 */
export function interruptedPatch(now: string): Pick<AgentRun, 'status' | 'error' | 'finishedAt'> {
  return { status: 'error', error: 'interrupted (app restarted)', finishedAt: now }
}

/**
 * A seat run may think for a long time; the backend stops *waiting* after this
 * long (15 minutes, `TODO_SEAT_TIMEOUT_MS` overrides it), and the page treats
 * a `running` row this old + the grace below as unrecoverable. Both sides read
 * the same numbers so a real run is never swept out from under the CLI.
 */
export const SEAT_RUN_TIMEOUT_MS = 15 * 60_000

/** The page waits a little past the backend timeout before it gives up. */
export const SEAT_RUN_STALE_MS = SEAT_RUN_TIMEOUT_MS + 2 * 60_000

export function isStaleRunning(run: Pick<AgentRun, 'status' | 'deletedAt'> | null | undefined): boolean {
  return Boolean(run && !run.deletedAt && run.status === 'running')
}

/* ── the decision ────────────────────────────────────────────────────────── */

/** Where a candidate stands right now. Callers read this from their own state. */
export interface ExecutionCandidate {
  /** a run for this task is in flight */
  taskRunning: boolean
  /** this task is already waiting in the queue */
  taskQueued: boolean
  /** runs in flight for the project (this backend) */
  projectRunning: number
  /** cards already queued for the project */
  projectQueued: number
  /** set when readiness failed (no repo, no binding, missing model, …) */
  blocker?: ExecutionBlocker | null
}

export type ExecutionDecision =
  | { kind: 'start' }
  | { kind: 'queue'; position: number }
  | { kind: 'drop'; reason: 'QUEUE_FULL' }
  | { kind: 'skip'; reason: 'ALREADY_RUNNING' | 'ALREADY_QUEUED' }
  | { kind: 'block'; reason: ExecutionBlocker }

/**
 * One decision function for every backend: blockers first, then single-flight,
 * then the project's concurrency and queue.
 *
 * `start` is the only decision that may open a socket or spawn a process.
 */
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

/**
 * Stage 39 — the queue decision on its own, for the card-drop path where the
 * only question is "start, wait, or refuse".
 */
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

/**
 * Nothing ran and nothing will: the caller must write this as the run's result
 * instead of leaving a `running` row behind.
 */
export function blockedOutcome(reason: ExecutionBlocker): { status: RunStatus; errorCode: AgentErrorCode | null; error: string } {
  const isAgentCode = /^[A-Z_]+$/.test(reason) && reason !== 'NO_LOCAL_REPO' && reason !== 'NO_BINDING' && reason !== 'NO_SEAT' && reason !== 'DESKTOP_ONLY'
  return {
    status: 'error',
    errorCode: isAgentCode ? (reason as AgentErrorCode) : 'INTERNAL',
    error: reason,
  }
}
