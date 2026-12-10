// Stage 31 — agent seats.
//
// A “seat” is a real CLI agent this app can drive: `pi` and `opencode`. They
// bring what a plain API call cannot — tools, the project's AGENTS.md as the
// system prompt, their own session history and compaction — so the app does not
// reimplement a prompt or a memory: it just gives them a chair.
//
// A seat belongs to a project (`attached`), and the chat inside a project or a
// task routes `@pi` / `@opencode` to it. S1 (this stage) only shows whether the
// CLI is installed, logged in and running; the routing lands in S2.
import type { MessageKey } from '@/i18n'

export type SeatId = 'pi' | 'opencode'

export const SEAT_IDS: readonly SeatId[] = ['pi', 'opencode'] as const

export interface SeatProbe {
  id: SeatId
  /** short label used in the chip: `pi`, `opencode` */
  label: string
  installed: boolean
  /** `1.8.0` / `2.5.0`, null when the probe failed */
  version: string | null
  /** null = not checked yet (shallow probe) */
  loggedIn: boolean | null
  /** a session started by this app is alive */
  running: boolean
  binary: string | null
  error: string | null
}

/** What the UI needs: the probes plus what the user configured. */
export interface SeatState {
  seats: SeatProbe[]
  /** projectId → attached seat ids */
  attached: Record<string, SeatId[]>
  /** preferred model per seat, passed to the CLI when a session starts */
  models: Partial<Record<SeatId, string>>
  at: string
}

export const SEAT_LABEL: Record<SeatId, MessageKey> = {
  pi: 'seat.pi',
  opencode: 'seat.opencode',
}

export function isSeatId(value: unknown): value is SeatId {
  return value === 'pi' || value === 'opencode'
}

/** Fixed order and only known ids — what a stored blob is normalised to. */
export function normalizeAttached(raw: unknown): Record<string, SeatId[]> {
  if (!raw || typeof raw !== 'object') return {}
  const out: Record<string, SeatId[]> = {}
  for (const [projectId, ids] of Object.entries(raw as Record<string, unknown>)) {
    if (!projectId || !Array.isArray(ids)) continue
    const seats = [...new Set(ids.filter(isSeatId))]
    if (seats.length) out[projectId] = seats
  }
  return out
}

/** A seat is usable when it is installed; login is a warning, not a blocker. */
export function seatUsable(seat: SeatProbe | undefined): boolean {
  return Boolean(seat?.installed)
}

export function seatStatus(seat: SeatProbe): 'ready' | 'login' | 'missing' | 'running' {
  if (seat.running) return 'running'
  if (!seat.installed) return 'missing'
  if (seat.loggedIn === false) return 'login'
  return 'ready'
}
