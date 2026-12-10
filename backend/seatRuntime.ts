// Stage 31 (S2) — the two CLI runtimes a seat can drive.
//
// pi:      long-lived `pi --mode rpc` process, strict JSONL, sessions are files.
// opencode: one `opencode run --format json` process per message, sessions are
//           server-side ids that `-s` continues.
//
// Both stream into the same `SeatRunEvent` vocabulary, so the page does not care
// which seat answered.
import type { SeatRunEvent, SeatThread } from '../src/shared/seatChat'
import { opencodeArgs, piArgs, type SeatId, type SeatPolicy } from '../src/shared/seats'
import {
  configureAcp,
  reapAcp,
  respondAcpPermission,
  sendOpencodeAcp,
  stopAcp,
} from './opencodeAcp'

const PI_TIMEOUT_MS = 300_000
const OPENCODE_TIMEOUT_MS = 300_000

interface PiSession {
  backend: 'pi'
  threadKey: string
  cwd: string
  proc: ReturnType<typeof tjs.spawn> | null
  /** one writer, serialised: two `getWriter()` calls fight over the lock */
  writer: WritableStreamDefaultWriter<Uint8Array> | null
  writing: Promise<void>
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

function lineSplit(chunk: string): string[] {
  return chunk.split('\n')
}

function decoder(): TextDecoder {
  return new TextDecoder()
}

/** Read a process stream line by line without readline's U+2028 splitting. */
function readLines(
  stream: ReadableStream<Uint8Array> | null,
  onLine: (line: string) => void,
): void {
  if (!stream) return
  const reader = stream.getReader()
  const dec = decoder()
  let pending = ''
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        pending += dec.decode(value, { stream: true })
        const parts = lineSplit(pending)
        pending = parts.pop() ?? ''
        for (const line of parts) {
          const clean = line.endsWith('\r') ? line.slice(0, -1) : line
          if (clean.trim()) onLine(clean)
        }
      }
      if (pending.trim()) onLine(pending.trim())
    } catch {
      // the process went away; the waiter below reports it
    }
  })()
}

function writeLine(session: PiSession, payload: unknown): void {
  const stream = session.proc?.stdin
  if (!stream) return
  const bytes = new TextEncoder().encode(`${JSON.stringify(payload)}\n`)
  session.writing = session.writing
    .then(async () => {
      if (!session.writer) session.writer = stream.getWriter()
      await session.writer.write(bytes)
    })
    .catch(() => {
      // the pipe closed: drop the writer so the next run re-acquires one
      try {
        session.writer?.releaseLock()
      } catch {
        // already released
      }
      session.writer = null
    })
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
    writer: null,
    writing: Promise.resolve(),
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
}): void {
  const session = ensurePiSession(
    input.threadKey,
    input.cwd,
    threads[input.threadKey],
    input.policy,
  )
  if (session.current) {
    input.emit({ runId: input.runId, kind: 'error', message: '该坐席还在回答上一条，稍等' })
    return
  }
  const timer = setTimeout(() => {
    if (session.current?.runId !== input.runId) return
    finishPi(session, '超时（300 秒没有结束）')
  }, PI_TIMEOUT_MS)
  session.current = { runId: input.runId, text: '', tools: [], emit: input.emit, timer }
  writeLine(session, { id: input.runId, type: 'prompt', message: input.text })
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

/** Kept for the one-shot `opencode run` path (unused once ACP is on). */
function sendOpencodeRun(input: {
  threadKey: string
  cwd: string
  text: string
  runId: string
  emit: (event: SeatRunEvent) => void
}): void {
  const resume = threads[input.threadKey]
  const args = [
    binOf('opencode'),
    ...opencodeArgs({
      sessionId: resume?.sessionId ?? null,
      model: modelFor('opencode'),
      policy: policyFor('opencode'),
      text: input.text,
    }),
  ]

  let text = ''
  let sessionId = resume?.sessionId ?? null
  const tools: { name: string; status: 'start' | 'end' | 'error'; summary: string }[] = []
  const proc = tjs.spawn(args, { cwd: input.cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const timer = setTimeout(() => {
    try {
      proc.kill()
    } catch {
      // already gone
    }
  }, OPENCODE_TIMEOUT_MS)
  let finished = false

  const done = (error?: string) => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    if (error) {
      input.emit({ runId: input.runId, kind: 'error', message: error })
      return
    }
    recordThread(input.threadKey, {
      backend: 'opencode',
      cwd: input.cwd,
      sessionId,
      sessionPath: null,
      lastAt: new Date().toISOString(),
    })
    input.emit({
      runId: input.runId,
      kind: 'done',
      text,
      sessionId,
      sessionPath: null,
      tools,
    })
  }

  readLines(proc.stdout, (line) => {
    let record: Record<string, unknown>
    try {
      record = JSON.parse(line) as Record<string, unknown>
    } catch {
      return
    }
    if (typeof record.sessionID === 'string') sessionId = record.sessionID
    const part = (record.part ?? {}) as Record<string, unknown>
    const partType = String(part.type ?? record.type ?? '')
    if (partType === 'text' && typeof part.text === 'string') {
      const chunk = part.text
      if (chunk) {
        text += chunk
        input.emit({ runId: input.runId, kind: 'delta', text: chunk })
      }
      return
    }
    if (partType === 'tool' || partType === 'tool-invocation') {
      const name = String(part.tool ?? part.name ?? 'tool')
      const status = part.state === 'error' ? 'error' : part.state === 'result' ? 'end' : 'start'
      const summary = String(part.id ?? '').slice(-8)
      tools.push({ name, status, summary })
      input.emit({ runId: input.runId, kind: 'tool', name, status, summary })
    }
  })
  readLines(proc.stderr, (line) => log(`opencode: ${line.slice(0, 200)}`))
  void proc.wait().then((status) => {
    if (status.exit_status === 0) done()
    else done(`opencode 退出码 ${status.exit_status}`)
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
