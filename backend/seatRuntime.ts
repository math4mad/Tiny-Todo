// Stage 31 (S2) — the two CLI runtimes a seat can drive.
//
// pi:      long-lived `pi --mode rpc` process, strict JSONL, sessions are files.
// opencode: one `opencode run --format json` process per message, sessions are
//           server-side ids that `-s` continues.
//
// Both stream into the same `SeatRunEvent` vocabulary, so the page does not care
// which seat answered.
import type { SeatRunEvent, SeatThread } from '../src/shared/seatChat'
import { SEAT_RUN_TIMEOUT_MS } from '../src/shared/execution'
import { piArgs, type SeatId, type SeatPolicy } from '../src/shared/seats'
import { JsonLineWriter, readLines } from './lineProtocol'
import {
  acpStatus,
  configureAcp,
  reapAcp,
  respondAcpPermission,
  sendOpencodeAcp,
  stopAcp,
} from './opencodeAcp'

/** `TODO_SEAT_TIMEOUT_MS` shortens the wait for tests; production uses 15 min. */
function seatTimeoutMs(): number {
  const env = (globalThis as { tjs?: { env?: Record<string, string | undefined> } }).tjs?.env
  const raw = Number(env?.TODO_SEAT_TIMEOUT_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : SEAT_RUN_TIMEOUT_MS
}

interface PiSession {
  backend: 'pi'
  threadKey: string
  cwd: string
  proc: ReturnType<typeof tjs.spawn> | null
  /** one serialised JSON-line writer for this child's stdin */
  out: JsonLineWriter
  buffer: string
  sessionId: string | null
  sessionPath: string | null
  current: { runId: string; text: string; tools: { name: string; status: 'start' | 'end' | 'error'; summary: string }[]; emit: (event: SeatRunEvent) => void; timer: ReturnType<typeof setTimeout> | null } | null
  /** a run waiting for its `get_session_stats` answer before it reports done */
  pending: { current: NonNullable<PiSession['current']>; fallback: ReturnType<typeof setTimeout> } | null
}

const piSessions = new Map<string, PiSession>()
let threads: Record<string, SeatThread> = {}
let sessionsDir = ''
let modelFor: (seat: SeatId) => string | undefined = () => undefined
let policyFor: (seat: SeatId) => SeatPolicy = () => 'confirm'
let gatePath: string | null = null
/** Absolute CLI paths: launchd's PATH cannot find either binary by name. */
let bins: Partial<Record<SeatId, string>> = {}
let log: (message: string) => void = () => undefined

/** The policy in force for a seat (read / confirm / trust). */
export function seatPolicy(seat: SeatId): SeatPolicy {
  return policyFor(seat)
}

export function seatThreads(): Record<string, SeatThread> {
  return { ...threads }
}

export function configureSeatRuntime(input: {
  sessionsDir: string
  saved: Record<string, SeatThread>
  modelFor: (seat: SeatId) => string | undefined
  policyFor?: (seat: SeatId) => SeatPolicy
  gatePath?: string | null
  bins?: Partial<Record<SeatId, string>>
  log: (message: string) => void
}): void {
  sessionsDir = input.sessionsDir
  threads = { ...input.saved }
  modelFor = input.modelFor
  policyFor = input.policyFor ?? (() => 'confirm')
  gatePath = input.gatePath ?? null
  bins = input.bins ?? {}
  log = input.log
  configureAcp({ bin: bins.opencode, policyFor, log })
}

function binOf(seat: SeatId): string {
  return bins[seat] ?? seat
}

/** What the page stores back after a run (session id/file + when). */
export function recordThread(key: string, thread: SeatThread): void {
  threads[key] = thread
}

export function savedThreads(): Record<string, SeatThread> {
  return { ...threads }
}

function writeLine(session: PiSession, payload: unknown): void {
  void session.out.write(payload)
}

function emitDone(session: PiSession, current: NonNullable<PiSession['current']>): void {
  recordThread(session.threadKey, {
    backend: 'pi',
    cwd: session.cwd,
    sessionId: session.sessionId,
    sessionPath: session.sessionPath,
    lastAt: new Date().toISOString(),
  })
  current.emit({
    runId: current.runId,
    kind: 'done',
    text: current.text,
    sessionId: session.sessionId,
    sessionPath: session.sessionPath,
    tools: current.tools,
  })
}

function finishPi(session: PiSession, error?: string): void {
  const current = session.current
  if (!current) return
  if (current.timer) clearTimeout(current.timer)
  session.current = null
  if (error) {
    current.emit({ runId: current.runId, kind: 'error', message: error })
    return
  }
  // Ask for the session file before reporting done: the page records it and the
  // *next* process resumes that file. A 2 s fallback keeps a slow answer from
  // holding the reply hostage — the id alone is enough to resume.
  const fallback = setTimeout(() => {
    if (session.pending?.current !== current) return
    session.pending = null
    emitDone(session, current)
  }, 2_000)
  session.pending = { current, fallback }
  writeLine(session, { id: `stats-${current.runId}`, type: 'get_session_stats' })
}

function handlePiRecord(session: PiSession, record: Record<string, unknown>): void {
  const type = String(record.type ?? '')
  const current = session.current

  if (type === 'response') {
    const command = String(record.command ?? '')
    const data = (record.data ?? {}) as Record<string, unknown>
    if (command === 'get_session_stats') {
      if (typeof data.sessionFile === 'string') session.sessionPath = data.sessionFile
      if (typeof data.sessionId === 'string') session.sessionId = data.sessionId
      const pending = session.pending
      session.pending = null
      if (pending) {
        clearTimeout(pending.fallback)
        emitDone(session, pending.current)
      }
    }
    if (command === 'get_state' && typeof data.sessionId === 'string') {
      session.sessionId = data.sessionId
    }
    return
  }

  if (!current) return

  if (type === 'message_update') {
    const event = (record.assistantMessageEvent ?? {}) as Record<string, unknown>
    if (event.type === 'text_delta' && typeof event.delta === 'string') {
      current.text += event.delta
      current.emit({ runId: current.runId, kind: 'delta', text: event.delta })
    }
    return
  }

  if (type === 'tool_execution_start' || type === 'tool_execution_end') {
    const name = String(record.toolName ?? record.name ?? 'tool')
    const status = type === 'tool_execution_start' ? 'start' : record.isError ? 'error' : 'end'
    const summary = String(record.toolCallId ?? '').slice(0, 8)
    current.tools.push({ name, status, summary })
    current.emit({ runId: current.runId, kind: 'tool', name, status, summary })
    return
  }

  if (type === 'extension_ui_request') {
    const method = String(record.method ?? '')
    if (method !== 'confirm') return // other extensions' status/widgets: ignore
    current.emit({
      runId: current.runId,
      kind: 'permission',
      requestId: String(record.id ?? ''),
      title: String(record.title ?? 'Allow this tool?'),
      message: String(record.message ?? ''),
    })
    return
  }

  if (type === 'agent_settled') {
    finishPi(session)
    return
  }
}

function ensurePiSession(
  threadKey: string,
  cwd: string,
  resume: SeatThread | undefined,
  override?: SeatPolicy,
): PiSession {
  const existing = piSessions.get(threadKey)
  if (existing?.proc) return existing

  const sessionPath = resume?.sessionPath ?? null
  const args = [
    binOf('pi'),
    ...piArgs({
      sessionsDir,
      sessionPath,
      sessionId: resume?.sessionId ?? null,
      threadKey,
      model: modelFor('pi'),
      policy: override ?? policyFor('pi'),
      gatePath,
    }),
  ]

  const proc = tjs.spawn(args, { cwd, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' })
  const session: PiSession = {
    backend: 'pi',
    threadKey,
    cwd,
    proc,
    out: new JsonLineWriter(proc.stdin),
    buffer: '',
    sessionId: resume?.sessionId ?? null,
    sessionPath,
    current: null,
    pending: null,
  }
  piSessions.set(threadKey, session)

  readLines(proc.stdout, (line) => {
    try {
      handlePiRecord(session, JSON.parse(line) as Record<string, unknown>)
    } catch {
      // a torn line: pi writes whole records, so this is noise
    }
  })
  readLines(proc.stderr, (line) => log(`pi: ${line.slice(0, 200)}`))
  void proc.wait().then((status) => {
    if (piSessions.get(threadKey) === session) piSessions.delete(threadKey)
    finishPi(session, `pi exited (${status.exit_status})`)
  })
  // learn the session id straight away, before the first prompt
  writeLine(session, { id: 'state-boot', type: 'get_state' })
  return session
}

export function sendPi(input: {
  threadKey: string
  cwd: string
  text: string
  runId: string
  emit: (event: SeatRunEvent) => void
  /** S35 — per-project override, applied when the process is spawned */
  policy?: SeatPolicy
  /** P1 — queue as a pi steering message instead of rejecting a busy session */
  steer?: boolean
}): 'started' | 'steered' | 'rejected' {
  const session = ensurePiSession(
    input.threadKey,
    input.cwd,
    threads[input.threadKey],
    input.policy,
  )
  if (session.current) {
    if (input.steer) {
      // pi RPC takes a prompt with `streamingBehavior: 'steer'` while the agent
      // is streaming: delivered after the current turn's tool calls, before the
      // next LLM call (docs/rpc-commands.md → prompt).
      writeLine(session, {
        id: input.runId,
        type: 'prompt',
        message: input.text,
        streamingBehavior: 'steer',
      })
      return 'steered'
    }
    input.emit({ runId: input.runId, kind: 'error', message: '该坐席还在回答上一条，稍等' })
    return 'rejected'
  }
  const timer = setTimeout(() => {
    if (session.current?.runId !== input.runId) return
    const current = session.current
    session.current = null
    // A slow CLI that already produced work is not a failed run: keep its text
    // and let the card be handed in. A run with nothing to show is really
    // stuck, so that one still fails.
    const text = current.text.trim()
    current.emit(
      text
        ? { runId: current.runId, kind: 'done', text, tools: current.tools }
        : {
            runId: current.runId,
            kind: 'error',
            message: `超时（${Math.round(seatTimeoutMs() / 60_000)} 分钟没有输出）`,
          },
    )
    // Free the child process so the next prompt starts from a clean session.
    session.proc?.kill()
  }, seatTimeoutMs())
  session.current = { runId: input.runId, text: '', tools: [], emit: input.emit, timer }
  writeLine(session, { id: input.runId, type: 'prompt', message: input.text })
  return 'started'
}

/** Stage 34 — opencode goes through ACP (long-lived, permissions, cancel). */
export function sendOpencode(input: {
  threadKey: string
  cwd: string
  text: string
  runId: string
  emit: (event: SeatRunEvent) => void
  policy?: SeatPolicy
}): void {
  const resume = threads[input.threadKey]
  void sendOpencodeAcp({
    ...input,
    resumeSessionId: resume?.sessionId ?? null,
    model: modelFor('opencode'),
  })
    .then(() => undefined)
    .catch((error) => {
      input.emit({
        runId: input.runId,
        kind: 'error',
        message: error instanceof Error ? error.message : String(error),
      })
    })
}

/** Answer an extension `confirm` request (Allow / Deny in the chat). */
export function respondPermission(threadKey: string, requestId: string, allow: boolean): boolean {
  if (!requestId) return false
  const session = piSessions.get(threadKey)
  if (session) {
    writeLine(session, { type: 'extension_ui_response', id: requestId, confirmed: allow })
    return true
  }
  // Stage 34 — opencode asks through ACP instead
  return respondAcpPermission(threadKey, requestId, allow)
}

/** Stage 34 — close idle seat processes; sessions stay resumable on disk. */
export function reapIdleSeats(idleMs: number): number {
  let closed = 0
  const now = Date.now()
  for (const [key, session] of piSessions) {
    if (session.current) continue
    const thread = threads[key]
    const lastAt = thread ? Date.parse(thread.lastAt) || 0 : 0
    if (now - lastAt < idleMs) continue
    try {
      session.proc?.kill()
    } catch {
      // already gone
    }
    piSessions.delete(key)
    closed += 1
  }
  return closed + reapAcp(idleMs)
}

/** Drop a seat's process (the session is on disk, the next run resumes it). */
export function stopSeat(threadKey?: string): void {
  stopAcp(threadKey)
  for (const [key, session] of piSessions) {
    if (threadKey && key !== threadKey) continue
    try {
      session.proc?.stdin?.close()
    } catch {
      // already closing
    }
    try {
      session.proc?.kill()
    } catch {
      // already gone
    }
    finishPi(session, '已停止')
    piSessions.delete(key)
  }
}

/**
 * P1-1 — how many seat threads this launch has open, and how many are busy.
 * "Seat looks stuck" and "seat is working" look identical from the page; the
 * panel needs the difference, so both runtimes report their in-flight prompts.
 */
export function seatStatus(): { sessions: number; active: number } {
  let sessions = piSessions.size
  let active = 0
  for (const session of piSessions.values()) if (session.current) active += 1
  const acp = acpStatus()
  sessions += acp.sessions
  active += acp.active
  return { sessions, active }
}
