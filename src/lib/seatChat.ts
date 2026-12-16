// Stage 31 (S2) — the page's handle on a seat run.
import { call, isDesktop, on } from './bridge'
import type { SeatId } from '@/shared/seats'
import type { ChatAttachment, ChatContextRef, ChatQuoteRef } from '@/shared/types'
import type { SeatRunEvent, SeatThread } from '@/shared/seatChat'

export async function sendSeatMessage(input: {
  threadKey: string
  backend: SeatId
  cwd: string
  text: string
  /** so the backend can apply the project's own seat policy */
  projectId?: string | null
  /** P0 — structured context chips to include in the seat prompt. */
  contextRefs?: ChatContextRef[]
  quotes?: ChatQuoteRef[]
  attachments?: ChatAttachment[]
  steer?: boolean
}): Promise<{ ok: boolean; runId?: string; error?: string; steered?: boolean }> {
  if (!isDesktop) return { ok: false, error: 'Desktop only' }
  try {
    return await call<{ ok: boolean; runId?: string; error?: string }>('seat:send', input)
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
