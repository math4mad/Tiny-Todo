// Stage 41 — one binding for "who does the work".
//
// Stage 31 bound a *seat* (`pi` / `opencode`) to a project, and Agent Academy
// bound an `AgentProfile` to nothing in particular. Both are the same thing to a
// project: an executor it can hand a card to. This module is that concept —
// `seat:pi`, `agent:agent_x` — so autopilot stores one id and the UI lists one
// kind of choice.
//
// A seat is a local CLI (its own tools, its own session); an agent is one model
// call through the gateway. They differ in capability — which the shared
// execution table already describes — but not in how they are bound or guarded.
import type {
  AgentModel,
  AgentProfile,
  AgentProvider,
  BillingPolicy,
  Billing,
} from './types'
import { agentBlocker, executionBackend, type ExecutionBackendId, type ExecutionBlocker } from './execution'
import type { SeatId } from './seats'

export type ExecutorKind = 'seat' | 'agent'

export interface ExecutorRef {
  kind: ExecutorKind
  /** a `SeatId` for seats, an `AgentProfile.id` for agents */
  target: string
}

/** `seat:pi` / `agent:agent_x` — the id stored in the app store. */
export function executorId(ref: ExecutorRef): string {
  return `${ref.kind}:${ref.target}`
}

/** Inverse of `executorId`; `null` for anything that is not a known shape. */
export function parseExecutorId(raw: unknown): ExecutorRef | null {
  if (typeof raw !== 'string') return null
  const [kind, ...rest] = raw.split(':')
  const target = rest.join(':').trim()
  if (!target) return null
  if (kind === 'seat') return target === 'pi' || target === 'opencode' ? { kind, target } : null
  if (kind === 'agent') return { kind, target }
  return null
}

/** One executor a project may bind. */
export interface Executor {
  /** `seat:pi` / `agent:agent_x` */
  id: string
  kind: ExecutorKind
  /** the raw id inside the kind */
  target: string
  /** what the chip and the toasts say */
  label: string
  backend: ExecutionBackendId
  /** set when it cannot run right now */
  blocker: ExecutionBlocker | null
  /** the model cost an agent executor implies (seats bill through their CLI) */
  billing: Billing | null
}

/** A seat plus what the probe learned about it. */
export interface SeatCandidate {
  id: SeatId
  label: string
  installed: boolean
  /** attached to the project the catalog is for */
  attached: boolean
}

export interface ExecutorCatalogInput {
  /** seats this machine knows about, with their probe result */
  seats: SeatCandidate[]
  agents: AgentProfile[]
  models: AgentModel[]
  providers: AgentProvider[]
  billingPolicy?: BillingPolicy
}

/** Seats first (they bring tools), then agents — both in their own stable order. */
export function executorCatalog(input: ExecutorCatalogInput): Executor[] {
  const modelById = new Map(input.models.filter((model) => !model.deletedAt).map((model) => [model.id, model]))
  const providerById = new Map(
    input.providers.filter((provider) => !provider.deletedAt).map((provider) => [provider.id, provider]),
  )
  const seats: Executor[] = input.seats.map((seat) => ({
    id: executorId({ kind: 'seat', target: seat.id }),
    kind: 'seat',
    target: seat.id,
    label: seat.label,
    backend: seat.id,
    blocker: seat.installed ? null : 'NO_SEAT',
    billing: null,
  }))
  const agents: Executor[] = input.agents
    .filter((agent) => !agent.deletedAt)
    .map((agent) => {
      const model = agent.modelId ? (modelById.get(agent.modelId) ?? null) : null
      const provider = model ? (providerById.get(model.providerId) ?? null) : null
      return {
        id: executorId({ kind: 'agent', target: agent.id }),
        kind: 'agent' as const,
        target: agent.id,
        label: agent.name,
        backend: 'agent' as ExecutionBackendId,
        blocker: agent.enabled
          ? agentBlocker(agent, model, provider, input.billingPolicy ?? 'any')
          : 'MODEL_DISABLED',
        billing: model?.billing ?? null,
      }
    })
  return [...seats, ...agents]
}

export function findExecutor(catalog: Executor[], id: string | null | undefined): Executor | null {
  if (!id) return null
  return catalog.find((executor) => executor.id === id) ?? null
}

/** The executor a project gets when it has no binding yet: the first usable one. */
export function defaultExecutor(catalog: Executor[]): Executor | null {
  return catalog.find((executor) => executor.blocker === null) ?? null
}

/** Everything autopilot needs to know about a stored binding. */
export interface ResolvedExecutor {
  ref: ExecutorRef
  id: string
  backend: ExecutionBackendId
  label: string
  /** why this binding cannot run, if it cannot */
  blocker: ExecutionBlocker | null
}

/**
 * Resolve the stored binding against the live catalog.
 *
 * A binding whose agent was deleted, or whose seat is no longer installed, is
 * reported with its blocker instead of silently doing nothing — that is what
 * makes a stale autopilot visible in the UI.
 */
export function resolveExecutor(
  raw: string | null | undefined,
  catalog: Executor[],
): ResolvedExecutor | null {
  const ref = parseExecutorId(raw)
  if (!ref) return null
  const found = findExecutor(catalog, raw)
  if (found) {
    return { ref, id: found.id, backend: found.backend, label: found.label, blocker: found.blocker }
  }
  // not in the catalog any more: keep the binding, report it as unready
  return {
    ref,
    id: executorId(ref),
    backend: ref.kind === 'seat' ? (ref.target as ExecutionBackendId) : 'agent',
    label: ref.target,
    blocker: ref.kind === 'seat' ? 'NO_SEAT' : 'NO_MODEL_BOUND',
  }
}

/** The capabilities line for a bound executor, for the settings panel. */
export function executorCapabilities(executor: Pick<Executor, 'backend'>) {
  return executionBackend(executor.backend).capabilities
}
