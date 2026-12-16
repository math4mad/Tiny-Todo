import { beforeEach, describe, expect, it } from 'vitest'
import {
  configureSeatRuntime,
  reapIdleSeats,
  respondPermission,
  savedThreads,
  sendOpencode,
  sendPi,
  stopSeat,
} from '../backend/seatRuntime'
import type { SeatRunEvent } from '../src/shared/seatChat'

/**
 * Integration tests for the seat state machine, driven by a fake child process.
 *
 * The real thing is a CLI writing newline-delimited JSON: pi over its own
 * record protocol (`message_update` / `agent_settled`), opencode over ACP
 * JSON-RPC. `FakeProc` gives both a stdin we can inspect and a stdout we can
 * push records into, so the whole path — spawn → stream → permission gate →
 * done, plus idle reaping and stop — runs for real, no CLI installed.
 */

interface FakeProc {
  stdout: ReadableStream<Uint8Array>
  stderr: ReadableStream<Uint8Array>
  stdin: WritableStream<Uint8Array>
  writes: string[]
  killed: boolean
  exited: boolean
  push(line: unknown): void
  endStdout(): void
  wait(): Promise<{ exit_status: number }>
  kill(): void
}

function fakeProc(): FakeProc {
  const encoder = new TextEncoder()
  const writes: string[] = []
  let stdoutController: ReadableStreamDefaultController<Uint8Array> | null = null
  let open = true
  let resolveWait: ((status: { exit_status: number }) => void) | null = null
  const wait = new Promise<{ exit_status: number }>((resolve) => {
    resolveWait = resolve
  })

  const proc: FakeProc = {
    stdout: new ReadableStream<Uint8Array>({
      start(controller) {
        stdoutController = controller
      },
    }),
    stderr: new ReadableStream<Uint8Array>({ start() {} }),
    // A locked WritableStream rejects close(); the real child stdin does not
    // care, so the fake mirrors `getWriter/write/releaseLock/close` directly.
    stdin: {
      getWriter() {
        return {
          async write(chunk: Uint8Array) {
            writes.push(new TextDecoder().decode(chunk))
          },
          releaseLock() {},
        }
      },
      close() {},
    } as unknown as WritableStream<Uint8Array>,
    writes,
    killed: false,
    exited: false,
    push(line) {
      if (!open || !stdoutController) return
      stdoutController.enqueue(encoder.encode(`${JSON.stringify(line)}\n`))
    },
    endStdout() {
      if (!open) return
      open = false
      try {
        stdoutController?.close()
      } catch {
        // already closed
      }
    },
    wait: () => wait,
    kill() {
      proc.killed = true
      if (proc.exited) return
      proc.exited = true
      proc.endStdout()
      resolveWait?.({ exit_status: 0 })
    },
  }
  return proc
}

let procs: { args: string[]; proc: FakeProc }[] = []

beforeEach(() => {
  procs = []
  ;(globalThis as { tjs?: unknown }).tjs = {
    homeDir: '/fake/home',
    spawn(args: string[]) {
      const proc = fakeProc()
      procs.push({ args, proc })
      return proc
    },
    async readFile() {
      throw new Error('no config yet')
    },
    async writeFile() {
      // record only
    },
  }
  configureSeatRuntime({
    sessionsDir: '/fake/sessions',
    saved: {},
    policyFor: () => 'confirm',
    gatePath: null,
    bins: { pi: 'pi-fake', opencode: 'opencode-fake' },
    modelFor: () => undefined,
    log: () => undefined,
  })
  stopSeat()
})

/** Let the pending promise chain (spawn → readLines → handler) run. */
async function flush(times = 6): Promise<void> {
  for (let index = 0; index < times; index += 1) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

const written = (proc: FakeProc): Record<string, unknown>[] =>
  proc.writes
    .join('')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>)

function collect(): { events: SeatRunEvent[]; emit: (event: SeatRunEvent) => void } {
  const events: SeatRunEvent[] = []
  return { events, emit: (event) => events.push(event) }
}

describe('pi seat — spawn → stream → done', () => {
  it('writes the prompt as a record and streams text deltas', async () => {
    const { events, emit } = collect()
    sendPi({ threadKey: 'thread-1', cwd: '/repo', text: 'do the thing', runId: 'run-1', emit })
    await flush()

    expect(procs).toHaveLength(1)
    expect(procs[0].args[0]).toBe('pi-fake')
    const lines = written(procs[0].proc)
    // the session id is asked for before the first prompt, then the prompt
    expect(lines[0]).toMatchObject({ type: 'get_state' })
    expect(lines.at(-1)).toMatchObject({ id: 'run-1', type: 'prompt', message: 'do the thing' })

    procs[0].proc.push({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'Hello ' },
    })
    procs[0].proc.push({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'world' },
    })
    await flush()

    expect(events.filter((event) => event.kind === 'delta')).toMatchObject([
      { kind: 'delta', text: 'Hello ' },
      { kind: 'delta', text: 'world' },
    ])
  })

  it('settles into one done event that carries the whole answer and the session file', async () => {
    const { events, emit } = collect()
    sendPi({ threadKey: 'thread-2', cwd: '/repo', text: 'go', runId: 'run-2', emit })
    await flush()

    procs[0].proc.push({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'partial' },
    })
    procs[0].proc.push({ type: 'agent_settled' })
    await flush()

    // settling asks for the session stats before reporting done
    expect(written(procs[0].proc).at(-1)).toMatchObject({
      type: 'get_session_stats',
      id: 'stats-run-2',
    })

    procs[0].proc.push({
      type: 'response',
      command: 'get_session_stats',
      data: { sessionId: 'sess-9', sessionFile: '/fake/sessions/sess-9.jsonl' },
    })
    await flush()

    const done = events.filter((event) => event.kind === 'done')
    expect(done).toHaveLength(1)
    expect(done[0]).toMatchObject({
      runId: 'run-2',
      text: 'partial',
      sessionId: 'sess-9',
      sessionPath: '/fake/sessions/sess-9.jsonl',
    })
    // the next run resumes this thread from the recorded session
    expect(savedThreads()['thread-2']).toMatchObject({
      backend: 'pi',
      cwd: '/repo',
      sessionId: 'sess-9',
      sessionPath: '/fake/sessions/sess-9.jsonl',
    })
  })

  it('closes the run with an error when the seat is stopped', async () => {
    const { events, emit } = collect()
    sendPi({ threadKey: 'thread-3', cwd: '/repo', text: 'go', runId: 'run-3', emit })
    await flush()
    stopSeat('thread-3')
    await flush()
    expect(events.at(-1)).toMatchObject({ kind: 'error', message: '已停止' })
  })
})

describe('permission gate', () => {
  it('surfaces a confirm request and answers it on the same session', async () => {
    const { events, emit } = collect()
    sendPi({ threadKey: 'thread-gate', cwd: '/repo', text: 'run rm', runId: 'run-gate', emit })
    await flush()

    procs[0].proc.push({
      type: 'extension_ui_request',
      id: 'req-1',
      method: 'confirm',
      title: 'Allow bash?',
      message: 'rm -rf build',
    })
    await flush()

    expect(events.at(-1)).toMatchObject({
      kind: 'permission',
      requestId: 'req-1',
      title: 'Allow bash?',
      message: 'rm -rf build',
    })

    expect(respondPermission('thread-gate', 'req-1', true)).toBe(true)
    await flush()
    expect(written(procs[0].proc).at(-1)).toMatchObject({
      type: 'extension_ui_response',
      id: 'req-1',
      confirmed: true,
    })

    expect(respondPermission('thread-gate', 'req-1', false)).toBe(true)
    await flush()
    expect(written(procs[0].proc).at(-1)).toMatchObject({ confirmed: false })

    // a thread with no live session falls through to the ACP side
    expect(respondPermission('thread-unknown', 'req-1', true)).toBe(false)
  })
})

describe('idle seats', () => {
  it('reaps a session whose thread has been idle, keeping the session on disk', async () => {
    const { emit } = collect()
    sendPi({ threadKey: 'thread-idle', cwd: '/repo', text: 'go', runId: 'run-idle', emit })
    await flush()
    procs[0].proc.push({ type: 'agent_settled' })
    await flush()
    procs[0].proc.push({
      type: 'response',
      command: 'get_session_stats',
      data: { sessionId: 'sess-idle', sessionFile: '/fake/sessions/sess-idle.jsonl' },
    })
    await flush()

    expect(reapIdleSeats(0)).toBe(1)
    expect(procs[0].proc.killed).toBe(true)
    // the recorded thread is what resumes it next time
    expect(savedThreads()['thread-idle']?.sessionId).toBe('sess-idle')
    expect(reapIdleSeats(0)).toBe(0)
  })
})

describe('opencode seat — ACP over stdio', () => {
  /** Wait for the next request with this method; returns the raw line. */
  async function next(
    proc: FakeProc,
    method: string,
    timeoutMs = 500,
  ): Promise<Record<string, unknown>> {
    const started = Date.now()
    for (;;) {
      const request = written(proc).find(
        (line) => line.method === method && typeof line.id === 'string',
      )
      if (request) return request
      if (Date.now() - started > timeoutMs) throw new Error(`no ${method} request was written`)
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }

  /** Answer the next request whose method matches, then hand control back. */
  async function answer(
    proc: FakeProc,
    method: string,
    result: Record<string, unknown>,
    timeoutMs = 500,
  ): Promise<Record<string, unknown>> {
    const started = Date.now()
    for (;;) {
      const request = written(proc).find(
        (line) => line.method === method && typeof line.id === 'string',
      )
      if (request) {
        proc.push({ jsonrpc: '2.0', id: request.id, result })
        return request
      }
      if (Date.now() - started > timeoutMs) throw new Error(`no ${method} request was written`)
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }

  it('handshakes, streams a chunk and finishes on session/prompt', async () => {
    const { events, emit } = collect()
    sendOpencode({ threadKey: 'acp-1', cwd: '/repo', text: 'fix it', runId: 'acp-run', emit })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(procs[0].args).toEqual(['opencode-fake', 'acp'])

    const proc = procs[0].proc
    await answer(proc, 'initialize', { agentCapabilities: {} })
    await answer(proc, 'session/new', { sessionId: 'acp-sess' })
    const prompt = await next(proc, 'session/prompt')
    expect(prompt.params).toMatchObject({
      sessionId: 'acp-sess',
      prompt: [{ type: 'text', text: 'fix it' }],
    })

    // stream while the prompt is still in flight
    proc.push({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'acp-sess',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'fixed' },
        },
      },
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(events.filter((event) => event.kind === 'delta')).toMatchObject([
      { kind: 'delta', text: 'fixed' },
    ])

    proc.push({ jsonrpc: '2.0', id: prompt.id, result: { stopReason: 'end_turn' } })
    await new Promise((resolve) => setTimeout(resolve, 20))

    const done = events.filter((event) => event.kind === 'done')
    expect(done).toHaveLength(1)
    expect(done[0]).toMatchObject({ runId: 'acp-run', sessionId: 'acp-sess', text: 'fixed' })
  })

  it('asks the human when opencode wants to touch the filesystem', async () => {
    const { events, emit } = collect()
    sendOpencode({ threadKey: 'acp-gate', cwd: '/repo', text: 'edit', runId: 'acp-gate-run', emit })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const proc = procs[0].proc
    await answer(proc, 'initialize', {})
    await answer(proc, 'session/new', { sessionId: 'acp-gate-sess' })
    const prompt = await next(proc, 'session/prompt')

    proc.push({
      jsonrpc: '2.0',
      id: 0,
      method: 'session/request_permission',
      params: {
        sessionId: 'acp-gate-sess',
        toolCall: { title: 'Write src/x.ts', kind: 'edit' },
        options: [
          { optionId: 'allow_once', kind: 'allow_once', name: 'Allow' },
          { optionId: 'reject_once', kind: 'reject_once', name: 'Deny' },
        ],
      },
    })
    await new Promise((resolve) => setTimeout(resolve, 20))

    const permission = events.find((event) => event.kind === 'permission')
    expect(permission).toMatchObject({ kind: 'permission', title: 'Allow Write src/x.ts?' })

    expect(respondPermission('acp-gate', String(permission?.requestId), true)).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(written(proc).at(-1)).toMatchObject({
      id: 0,
      result: { outcome: { outcome: 'selected', optionId: 'allow_once' } },
    })

    proc.push({ jsonrpc: '2.0', id: prompt.id, result: { stopReason: 'end_turn' } })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(events.at(-1)).toMatchObject({ kind: 'done' })
  })
})

describe('pi seat — hard timeout', () => {
  /** The timeout is configurable so the test does not wait 15 minutes. */
  function shortTimeout(): void {
    const stubbed = (globalThis as { tjs?: { env?: Record<string, string> } }).tjs
    if (stubbed) stubbed.env = { TODO_SEAT_TIMEOUT_MS: '20' }
  }

  it('keeps the work already produced instead of judging the run failed', async () => {
    shortTimeout()
    const { events, emit } = collect()
    sendPi({ threadKey: 'slow-1', cwd: '/repo', text: 'slow task', runId: 'run-slow', emit })
    await flush()

    procs[0].proc.push({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'half an answer' },
    })
    await flush()
    await new Promise((resolve) => setTimeout(resolve, 60))

    expect(events.filter((event) => event.kind === 'error')).toHaveLength(0)
    expect(events.filter((event) => event.kind === 'done')).toMatchObject([
      { runId: 'run-slow', text: 'half an answer' },
    ])
    // the stuck child is freed, so the next prompt starts clean
    expect(procs[0].proc.killed).toBe(true)
  })

  it('still fails a run that never produced any text', async () => {
    shortTimeout()
    const { events, emit } = collect()
    sendPi({ threadKey: 'slow-2', cwd: '/repo', text: 'stuck', runId: 'run-stuck', emit })
    await flush()
    await new Promise((resolve) => setTimeout(resolve, 60))

    const errors = events.filter((event) => event.kind === 'error')
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ runId: 'run-stuck' })
    expect(String((errors[0] as { message?: string }).message)).toContain('没有输出')
  })
})

describe('pi seat — steer while streaming', () => {
  it('queues a prompt with streamingBehavior=steer instead of rejecting', async () => {
    const first = collect()
    expect(
      sendPi({ threadKey: 'thread-steer', cwd: '/repo', text: 'first', runId: 'run-s1', emit: first.emit }),
    ).toBe('started')
    await flush()

    const second = collect()
    const outcome = sendPi({
      threadKey: 'thread-steer',
      cwd: '/repo',
      text: 'steer this',
      runId: 'run-s2',
      emit: second.emit,
      steer: true,
    })
    await flush()

    expect(outcome).toBe('steered')
    expect(procs).toHaveLength(1)
    expect(written(procs[0].proc).at(-1)).toMatchObject({
      id: 'run-s2',
      type: 'prompt',
      message: 'steer this',
      streamingBehavior: 'steer',
    })
    expect(second.events).toEqual([])
  })
})
