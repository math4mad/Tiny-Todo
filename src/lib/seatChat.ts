// Stage 31 (S2) — the page's handle on a seat run.
import { call, isDesktop, on } from './bridge'
import type { SeatId } from '@/shared/seats'
import type { SeatRunEvent, SeatThread } from '@/shared/seatChat'
import type { RunManifest, RunWorkspace } from '@/shared/types'
import type { RunWorkspaceRollbackResult } from '@/shared/runManifest'

export async function sendSeatMessage(input: {
  threadKey: string
  backend: SeatId
  cwd: string
  text: string
  /** so the backend can apply the project's own seat policy */
  projectId?: string | null
  steer?: boolean
  /** Stage 84 — ask the backend for a fresh per-run worktree when possible */
  isolate?: boolean
  /** optional short label for the run branch's auto-commit */
  label?: string
}): Promise<{
  ok: boolean
  runId?: string
  error?: string
  steered?: boolean
  workspace?: RunWorkspace
}> {
  if (!isDesktop) return { ok: false, error: 'Desktop only' }
  try {
    return await call<{
      ok: boolean
      runId?: string
      error?: string
      workspace?: RunWorkspace
    }>('seat:send', input)
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Answer a gate request: the seat continues (allow) or aborts the tool (deny). */
export async function respondSeat(threadKey: string, requestId: string, allow: boolean): Promise<boolean> {
  if (!isDesktop) return false
  try {
    const result = await call<{ ok?: boolean }>('seat:respond', { threadKey, requestId, allow })
    return result?.ok === true
  } catch {
    return false
  }
}

export async function seatThreads(): Promise<Record<string, SeatThread>> {
  if (!isDesktop) return {}
  try {
    return await call<Record<string, SeatThread>>('seat:threads')
  } catch {
    return {}
  }
}

export async function stopSeat(threadKey?: string): Promise<void> {
  if (!isDesktop) return
  try {
    await call('seat:stop', threadKey ? { threadKey } : {})
  } catch {
    // stopping is best effort
  }
}

/** Subscribe to the streamed run events; returns the unsubscribe. */
export function onSeatEvent(listener: (event: SeatRunEvent) => void): () => void {
  if (!isDesktop) return () => undefined
  return on('seat:event', (payload) => {
    const event = payload as SeatRunEvent
    if (!event || typeof event.runId !== 'string') return
    listener(event)
  })
}

/** Stage 80 — M3: ask the backend for the auto-captured run manifest at finish. */
export async function seatRunManifest(input: {
  runId: string
  cwd: string
  tools: { name: string; status: 'start' | 'end' | 'error' }[]
  /** Stage 84 — outcome lets the backend finalize / auto-commit the run workspace */
  ok?: boolean
}): Promise<RunManifest | null> {
  if (!isDesktop) return null
  try {
    return (await call<RunManifest | null>('seat:manifest', input)) ?? null
  } catch {
    return null
  }
}

/** Stage 84 — explicit rollback of a failed run's isolated worktree. */
export async function rollbackRunWorkspace(input: {
  mainCwd: string
  path: string
  branch?: string | null
  baseSha?: string | null
}): Promise<RunWorkspaceRollbackResult> {
  if (!isDesktop) return { ok: false, error: 'Desktop only' }
  try {
    return await call<RunWorkspaceRollbackResult>('seat:workspace:rollback', input)
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
