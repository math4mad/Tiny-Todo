// Stage 31 (S2) — talking to a seat.
//
// One seat run = one prompt to a CLI agent. The backend streams what the CLI
// says as `SeatRunEvent`s; the page shows them live and only writes the finished
// answer into the library (one save per reply, not one per token).
import type { SeatId } from './seats'

export type SeatToolStatus = 'start' | 'end' | 'error'

export type SeatRunEvent =
  | { runId: string; kind: 'delta'; text: string }
  | { runId: string; kind: 'tool'; name: string; status: SeatToolStatus; summary: string }
  | { runId: string; kind: 'status'; text: string }
  /** the gate extension asking whether a tool may run (S3) */
  | { runId: string; kind: 'permission'; requestId: string; title: string; message: string }
  | {
      runId: string
      kind: 'done'
      text: string
      sessionId: string | null
      sessionPath: string | null
      tools: { name: string; status: SeatToolStatus; summary: string }[]
    }
  | { runId: string; kind: 'error'; message: string }

/** A thread keeps one CLI session so the conversation survives restarts. */
export interface SeatThread {
  backend: SeatId
  /** the folder the CLI runs in — the project's repo folder */
  cwd: string
  sessionId: string | null
  sessionPath: string | null
  lastAt: string
}

const SEAT_PREFIX = /^@(pi|opencode)\b[:,]?\s*/i

/**
 * `@pi 看看 Stage 目录` → `{ seat: 'pi', prompt: '看看 Stage 目录' }`.
 *
 * Only a *leading* mention routes the message: an `@pi` in the middle of a
 * sentence is text for the built-in agents, not a seat switch.
 */
export function parseSeatMention(text: string): { seat: SeatId; prompt: string } | null {
  const match = SEAT_PREFIX.exec(text.trim())
  if (!match) return null
  const seat = match[1].toLowerCase() as SeatId
  const prompt = text.trim().slice(match[0].length).trim()
  return prompt ? { seat, prompt } : null
}

/** The seats mentioned anywhere in a line (used to warn before sending). */
export function seatMentions(text: string): SeatId[] {
  const found = new Set<SeatId>()
  for (const match of text.matchAll(/@(pi|opencode)\b/gi)) {
    found.add(match[1].toLowerCase() as SeatId)
  }
  return [...found]
}

/** `task:<id>` / `project:<id>` — one session per thread, per seat. */
export function threadKeyFor(scope: { taskId?: string | null; projectId?: string | null }): string {
  const base = scope.taskId ? `task:${scope.taskId}` : `project:${scope.projectId ?? ''}`
  return base
}

export function threadKeyWithSeat(key: string, seat: SeatId): string {
  return `${key}#${seat}`
}
