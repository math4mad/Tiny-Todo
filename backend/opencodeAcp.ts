// Stage 34 — opencode over ACP (Agent Client Protocol).
//
// `opencode acp` is a long-lived stdio JSON-RPC server. One process per thread
// gives what the one-shot `opencode run --format json` could not: a native
// permission request (Allow / Deny in the chat), cancellation, and a model that
// can be switched mid-conversation.
//
// Protocol observed on opencode 2.5.0 (protocolVersion 1):
//   initialize            → agentCapabilities, authMethods
//   session/new           { cwd, mcpServers } → { sessionId, configOptions }
//   session/load          { sessionId, cwd, mcpServers } → resume
//   session/prompt        { sessionId, prompt:[{type:'text',text}] } → { stopReason }
//   session/cancel        { sessionId }
//   session/set_config_option { sessionId, configId:'model', value }
//   ⇠ session/update       { sessionId, update:{ sessionUpdate: … } }
//   ⇠ session/request_permission { sessionId, toolCall, options:[{optionId,kind,name}] }
import type { SeatRunEvent } from '../src/shared/seatChat'
import type { SeatPolicy } from '../src/shared/seats'

interface JsonRpcError {
  code: number
  message: string
}

interface PendingPermission {
  requestId: string
  /** raw JSON-RPC id the agent used (number `0`), not the stringified map key */
  jsonRpcId: string | number | null
  /** allow option id, deny option id — chosen by `kind` */
  allow: string[]
  reject: string[]
}

interface AcpSession {
  threadKey: string
  cwd: string
  proc: ReturnType<typeof tjs.spawn> | null
  writer: WritableStreamDefaultWriter<Uint8Array> | null
  writing: Promise<void>
  /** request id → resolver, for commands waiting on a response */
  waiting: Map<string, (message: Record<string, unknown>) => void>
  nextId: number
  ready: Promise<void> | null
  sessionId: string | null
  current: {
    runId: string
    /** false until `session/prompt` is sent: `session/load` replays history as
     *  ordinary `agent_message_chunk` updates, which must not count as an answer */
    prompting: boolean
    text: string
    tools: { name: string; status: 'start' | 'end' | 'error'; summary: string }[]
    emit: (event: SeatRunEvent) => void
    timer: ReturnType<typeof setTimeout> | null
  } | null
  permissions: Map<string, PendingPermission>
  lastUsedAt: number
  /** set while `initialize` has not answered yet */
  initialized: boolean
  /** policy in force for this session (read / confirm / trust) */
  policy: SeatPolicy
}

const ACP_TIMEOUT_MS = 300_000
const sessions = new Map<string, AcpSession>()
let bin = 'opencode'
let policyFor: (seat: 'opencode') => SeatPolicy = () => 'confirm'
let log: (message: string) => void = () => undefined

export function configureAcp(input: {
  bin?: string
  policyFor: (seat: 'opencode') => SeatPolicy
  log: (message: string) => void
}): void {
  bin = input.bin ?? bin
  policyFor = input.policyFor
  log = input.log
}

let permissionEnsured = false

/**
 * Write `~/.config/opencode/opencode.json` with `edit`/`write`/`bash` set to
 * `ask`, so opencode always requests permission before touching the filesystem
 * and this app can answer per seat policy. Merges any user config instead of
 * overwriting it. Done once per process; the app never resets a user's choice.
 */
async function ensureOpencodePermission(): Promise<void> {
  if (permissionEnsured) return
  const file = `${tjs.homeDir}/.config/opencode/opencode.json`
  let existing: Record<string, unknown> = {}
  try {
    existing = JSON.parse(new TextDecoder().decode(await tjs.readFile(file))) as Record<string, unknown>
  } catch {
    // no config yet — start fresh
  }
  const prev =
    existing.permission && typeof existing.permission === 'object'
      ? (existing.permission as Record<string, unknown>)
      : {}
  existing.permission = { ...prev, edit: 'ask', write: 'ask', bash: 'ask' }
  await tjs.writeFile(file, `${JSON.stringify(existing, null, 2)}\n`)
  permissionEnsured = true
  log('acp: ensured opencode permission=ask config')
}

function emitTo(session: AcpSession, event: SeatRunEvent): void {
  session.current?.emit(event)
}

function readLines(stream: ReadableStream<Uint8Array> | null, onLine: (line: string) => void): void {
  if (!stream) return
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        pending += decoder.decode(value, { stream: true })
        const parts = pending.split('\n')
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

function write(session: AcpSession, payload: unknown): void {
  const stream = session.proc?.stdin
  if (!stream) return
  const bytes = new TextEncoder().encode(`${JSON.stringify(payload)}\n`)
  session.writing = session.writing
    .then(async () => {
      if (!session.writer) session.writer = stream.getWriter()
      await session.writer.write(bytes)
    })
    .catch(() => {
      try {
        session.writer?.releaseLock()
      } catch {
        // already released
      }
      session.writer = null
    })
}

/** Send a request and wait for its response (or a timeout). */
function request(
  session: AcpSession,
  method: string,
  params: Record<string, unknown>,
  timeoutMs = 20_000,
): Promise<Record<string, unknown>> {
  const id = `${method}-${++session.nextId}`
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      session.waiting.delete(id)
      reject(new Error(`${method} timed out`))
    }, timeoutMs)
    session.waiting.set(id, (message) => {
      clearTimeout(timer)
      session.waiting.delete(id)
      const error = message.error as JsonRpcError | undefined
      if (error) reject(new Error(`${method}: ${error.message}`))
      else resolve((message.result ?? {}) as Record<string, unknown>)
    })
    write(session, { jsonrpc: '2.0', id, method, params })
  })
}

function chunkText(update: Record<string, unknown>): string {
  const content = (update.content ?? {}) as Record<string, unknown>
  if (content.type === 'text' && typeof content.text === 'string') return content.text
  return ''
}

function handleNotification(session: AcpSession, message: Record<string, unknown>): void {
  const method = String(message.method ?? '')
  const params = (message.params ?? {}) as Record<string, unknown>

  if (method === 'session/update') {
    const update = (params.update ?? {}) as Record<string, unknown>
    const kind = String(update.sessionUpdate ?? '')
    if (kind === 'agent_message_chunk') {
      const text = chunkText(update)
      if (text && session.current?.prompting) {
        session.current.text += text
        emitTo(session, { runId: session.current.runId, kind: 'delta', text })
      }
      return
    }
    if (kind === 'tool_call' || kind === 'tool_call_update') {
      if (!session.current?.prompting) return
      const name = String(update.title ?? update.toolName ?? 'tool')
      const status = String(update.status ?? '')
      const mapped = status === 'completed' ? 'end' : status === 'failed' ? 'error' : 'start'
      if (session.current) {
        const summary = String(update.toolCallId ?? '').slice(0, 8)
        session.current.tools.push({ name, status: mapped, summary })
        emitTo(session, { runId: session.current.runId, kind: 'tool', name, status: mapped, summary })
      }
      return
    }
    if (kind === 'usage_update' && session.current) {
      const used = Number(update.used ?? 0)
      emitTo(session, {
        runId: session.current.runId,
        kind: 'status',
        text: `tokens ${used}`,
      })
    }
    return
  }

  if (method === 'session/request_permission') {
    const toolCall = (params.toolCall ?? {}) as Record<string, unknown>
    const options = Array.isArray(params.options) ? (params.options as Record<string, unknown>[]) : []
    const pick = (kinds: string[]): string[] =>
      options
        .filter((option) => kinds.includes(String(option.kind ?? '')))
        .map((option) => String(option.optionId ?? ''))
        .filter(Boolean)
    const jsonRpcId =
      typeof message.id === 'string' || typeof message.id === 'number' ? (message.id as string | number) : null
    const requestId = jsonRpcId !== null ? String(jsonRpcId) : `perm_${Date.now().toString(36)}`
    const allow = pick(['allow_once', 'allow_always'])
    const reject = pick(['reject_once', 'reject_always'])
    session.permissions.set(requestId, { requestId, jsonRpcId, allow, reject })

    const policy = session.policy ?? 'confirm'
    if (policy === 'trust' || policy === 'read') {
      // auto-answer: trust allows, read blocks anything that touches the folder
      session.permissions.delete(requestId)
      write(session, {
        jsonrpc: '2.0',
        id: jsonRpcId ?? requestId,
        result: {
          outcome: {
            outcome: 'selected',
            optionId: (policy === 'trust' ? allow[0] : reject[0]) ?? (policy === 'trust' ? 'allow_once' : 'reject_once'),
          },
        },
      })
      return
    }
    // confirm → hand to the UI (chat Allow / Deny, or the native dialog)
    emitTo(session, {
      runId: session.current?.runId ?? 'unknown',
      kind: 'permission',
      requestId,
      title: `Allow ${String(toolCall.title ?? toolCall.toolName ?? 'tool')}?`,
      message: String(toolCall.kind ?? ''),
    })
    return
  }

  if (method === 'session/update' && params.update) return
  log(`acp: ${method || 'unknown notification'}`)
}

function handleMessage(session: AcpSession, message: Record<string, unknown>): void {
  const id = typeof message.id === 'string' ? message.id : null
  if (id && session.waiting.has(id)) {
    session.waiting.get(id)?.(message)
    return
  }
  if (typeof message.method === 'string') {
    // server → client request (permission); answer handled in respondAcpPermission
    handleNotification(session, message)
    return
  }
  // a response to a request we already timed out on: ignore
}

async function ensureSession(threadKey: string, cwd: string, resumeSessionId: string | null): Promise<AcpSession> {
  const existing = sessions.get(threadKey)
  if (existing?.proc) {
    existing.lastUsedAt = Date.now()
    return existing
  }

  await ensureOpencodePermission()

  const proc = tjs.spawn([bin, 'acp'], {
    cwd,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const session: AcpSession = {
    threadKey,
    cwd,
    proc,
    writer: null,
    writing: Promise.resolve(),
    waiting: new Map(),
    nextId: 0,
    ready: null,
    sessionId: resumeSessionId,
    current: null,
    permissions: new Map(),
    lastUsedAt: Date.now(),
    initialized: false,
    policy: policyFor('opencode'),
  }
  sessions.set(threadKey, session)

  readLines(proc.stdout, (line) => {
    let message: Record<string, unknown>
    try {
      message = JSON.parse(line) as Record<string, unknown>
    } catch {
      return
    }
    handleMessage(session, message)
  })
  readLines(proc.stderr, (line) => log(`opencode acp: ${line.slice(0, 200)}`))
  void proc.wait().then(() => {
    if (sessions.get(threadKey) === session) sessions.delete(threadKey)
    if (session.current) {
      const current = session.current
      session.current = null
      if (current.timer) clearTimeout(current.timer)
      current.emit({ runId: current.runId, kind: 'error', message: 'opencode acp exited' })
    }
  })
  return session
}

async function handshake(session: AcpSession, model: string | undefined): Promise<void> {
  if (!session.initialized) {
    await request(session, 'initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } },
    })
    session.initialized = true
  }
  if (!session.sessionId) {
    const created = await request(session, 'session/new', {
      cwd: session.cwd,
      mcpServers: [],
    })
    session.sessionId = typeof created.sessionId === 'string' ? created.sessionId : null
    if (!session.sessionId) throw new Error('opencode acp returned no session')
  } else {
    // loadSession is advertised by the agent; ignore a failure and keep the id
    await request(session, 'session/load', {
      sessionId: session.sessionId,
      cwd: session.cwd,
      mcpServers: [],
    }).catch(() => undefined)
  }
  if (model) {
    await request(session, 'session/set_config_option', {
      sessionId: session.sessionId,
      configId: 'model',
      value: model,
    }).catch((error) => log(`acp: model not set (${String(error)})`))
  }
}

export async function sendOpencodeAcp(input: {
  threadKey: string
  cwd: string
  text: string
  runId: string
  emit: (event: SeatRunEvent) => void
  resumeSessionId?: string | null
  model?: string
  policy?: SeatPolicy
}): Promise<void> {
  const session = await ensureSession(input.threadKey, input.cwd, input.resumeSessionId ?? null)
  session.policy = input.policy ?? policyFor('opencode')
  if (session.current) {
    input.emit({ runId: input.runId, kind: 'error', message: '该坐席还在回答上一条，稍等' })
    return
  }

  session.current = {
    runId: input.runId,
    prompting: false,
    text: '',
    tools: [],
    emit: input.emit,
    timer: null,
  }
  const timer = setTimeout(() => {
    if (session.current?.runId !== input.runId) return
    void request(session, 'session/cancel', { sessionId: session.sessionId }).catch(() => undefined)
    finish(session, '超时（300 秒没有结束）')
  }, ACP_TIMEOUT_MS)
  session.current.timer = timer

  try {
    await handshake(session, input.model)
    if (session.current) session.current.prompting = true
    const response = await request(
      session,
      'session/prompt',
      {
        sessionId: session.sessionId,
        prompt: [{ type: 'text', text: input.text }],
      },
      ACP_TIMEOUT_MS,
    )
    void response
    finish(session)
  } catch (error) {
    finish(session, error instanceof Error ? error.message : String(error))
  }
}

function finish(session: AcpSession, error?: string): void {
  const current = session.current
  if (!current) return
  if (current.timer) clearTimeout(current.timer)
  session.current = null
  session.lastUsedAt = Date.now()
  if (error) {
    current.emit({ runId: current.runId, kind: 'error', message: error })
    return
  }
  current.emit({
    runId: current.runId,
    kind: 'done',
    text: current.text,
    sessionId: session.sessionId,
    sessionPath: null,
    tools: current.tools,
  })
}

/**
 * Answer a permission request. ACP wants `{outcome:{outcome:'selected',optionId}}`;
 * a missing option falls back to a plain reject so the agent never hangs.
 */
export function respondAcpPermission(threadKey: string, requestId: string, allow: boolean): boolean {
  const session = sessions.get(threadKey)
  if (!session) return false
  const pending = session.permissions.get(requestId)
  if (!pending) return false
  session.permissions.delete(requestId)
  const optionId = (allow ? pending.allow[0] : pending.reject[0]) ?? (allow ? 'allow_once' : 'reject_once')
  write(session, {
    jsonrpc: '2.0',
    id: pending.jsonRpcId ?? requestId,
    result: { outcome: { outcome: 'selected', optionId } },
  })
  return true
}

/** Cancel the running prompt of one thread (or all). */
export function stopAcp(threadKey?: string): void {
  for (const [key, session] of sessions) {
    if (threadKey && key !== threadKey) continue
    if (session.current && session.sessionId) {
      void request(session, 'session/cancel', { sessionId: session.sessionId }).catch(() => undefined)
    }
    try {
      session.proc?.kill()
    } catch {
      // already gone
    }
    sessions.delete(key)
  }
}

/** Close processes that have been idle past `idleMs`; sessions stay resumable. */
export function reapAcp(idleMs: number): number {
  const now = Date.now()
  let closed = 0
  for (const [key, session] of sessions) {
    if (session.current) continue
    if (now - session.lastUsedAt < idleMs) continue
    try {
      session.proc?.kill()
    } catch {
      // already gone
    }
    sessions.delete(key)
    closed += 1
  }
  return closed
}

/** The seat policy decides whether opencode may act without asking. */
export function acpPolicy(): SeatPolicy {
  return policyFor('opencode')
}
