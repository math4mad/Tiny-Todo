// The one executor a project can hand cards to: the pi seat.
import type { ExecutionBackendId, ExecutionBlocker } from './execution'
import type { SeatId } from './seats'

export type ExecutorKind = 'seat'

export interface ExecutorRef {
  kind: ExecutorKind
  target: SeatId
}

/** `seat:pi` — the id stored in the app store. */
export function executorId(ref: ExecutorRef): string {
  return `${ref.kind}:${ref.target}`
}

/** Inverse of `executorId`; `null` for anything that is not the pi seat. */
export function parseExecutorId(raw: unknown): ExecutorRef | null {
  if (typeof raw !== 'string') return null
  if (raw === 'seat:pi') return { kind: 'seat', target: 'pi' }
  return null
}

export interface Executor {
  id: string
  kind: ExecutorKind
  target: SeatId
  label: string
  backend: ExecutionBackendId
  blocker: ExecutionBlocker | null
}

export interface SeatCandidate {
  id: SeatId
  label: string
  installed: boolean
  attached: boolean
}

export interface ExecutorCatalogInput {
  seats: SeatCandidate[]
}

export function executorCatalog(input: ExecutorCatalogInput): Executor[] {
  return input.seats.map((seat) => ({
    id: executorId({ kind: 'seat', target: seat.id }),
    kind: 'seat',
    target: seat.id,
    label: seat.label,
    backend: 'pi',
    blocker: seat.installed ? null : 'NO_SEAT',
  }))
}

export function findExecutor(catalog: Executor[], id: string | null | undefined): Executor | null {
  if (!id) return null
  return catalog.find((executor) => executor.id === id) ?? null
}

export function defaultExecutor(catalog: Executor[]): Executor | null {
  return catalog.find((executor) => executor.blocker === null) ?? null
}

export interface ResolvedExecutor {
  ref: ExecutorRef
  id: string
  backend: ExecutionBackendId
  label: string
  blocker: ExecutionBlocker | null
}

export function resolveExecutor(
  raw: string | null | undefined,
  catalog: Executor[],
): ResolvedExecutor | null {
  const ref = parseExecutorId(raw)
  if (!ref) return null
  const found = findExecutor(catalog, raw)
  return {
    ref,
    id: executorId(ref),
    backend: 'pi',
    label: found?.label ?? ref.target,
    blocker: found?.blocker ?? null,
  }
}

export function executorCapabilities(executor: Pick<Executor, 'backend'>) {
  return executionBackend(executor.backend).capabilities
}

import { executionBackend } from './execution'
