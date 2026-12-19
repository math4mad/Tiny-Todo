import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SeatRunEvent } from '../src/shared/seatChat'
import type { RunWorkspace } from '../src/shared/types'
import { summarizeToolCalls } from '../src/shared/runManifest'

/**
 * Integration tests for autopilot: the state machine that turns "a card landed
 * in Doing" into a seat run, a chat thread, and a card handed in for review.
 *
 * The seat itself is a child process, so the test installs a fake `window.tiny`
 * (the desktop bridge) before importing the module: `seat:send` answers with a
 * run id, `seat:event` pushes are fed by the test, and every bridge call is
 * recorded. The Redux store is the real one, so run rows, chat messages and the
 * review hand-off are asserted on real state rather than on mocks.
 */

interface BridgeCall {
  method: string
  params: unknown
}

const calls: BridgeCall[] = []
const listeners = new Map<string, Set<(payload: unknown) => void>>()
const confirms: { title: string; detail?: string }[] = []
let runSeq = 0
let seatSendOk = true
let seatWorkspace: RunWorkspace | null = null
let manifestOk: boolean | null = null

function emit(event: SeatRunEvent): void {
  for (const handler of listeners.get('seat:event') ?? []) handler(event)
}

const fakeTiny = {
    api: {
      async call(method: string, params?: unknown) {
        calls.push({ method, params })
        if (method === 'seat:send') {
          if (!seatSendOk) return { ok: false, error: 'no seat' }
          runSeq += 1
          return {
            ok: true,
            runId: `seat_run_${runSeq}`,
            ...(seatWorkspace ? { workspace: seatWorkspace } : {}),
          }
        }
        if (method === 'seat:respond') return { ok: true }
        if (method === 'seat:workspace:rollback') {
          return { ok: true, rolledBackAt: '2026-12-19T00:05:00.000Z' }
        }
        if (method === 'seat:manifest') {
          const input = (params ?? {}) as {
            runId?: string
            cwd?: string
            tools?: { name?: unknown; status?: unknown }[]
            ok?: boolean
          }
          manifestOk = input.ok ?? null
          return {
            startSha: 'aaaaaaa',
            endSha: 'bbbbbbb',
            branch: seatWorkspace?.branch ?? 'main',
            dirtyBefore: false,
            dirtyAfter: true,
            cwd: input.cwd ?? '/repo/unknown',
            env: { node: '22.0.0', pi: '1.10.0', app: '0.1.0' },
            dependencyDigest: 'sha256:abc123',
            toolCalls: summarizeToolCalls(input.tools ?? []),
            diff: { files: 2, insertions: 5, deletions: 1 },
            ...(seatWorkspace
              ? {
                  workspace: {
                    ...seatWorkspace,
                    cleanup: input.ok === false ? 'kept' : 'kept',
                    autoCommitted: input.ok !== false,
                  },
                }
              : {}),
            capturedAt: '2026-12-19T00:00:00.000Z',
          }
        }
        return undefined
      },
      on(event: string, handler: (payload: unknown) => void) {
        const set = listeners.get(event) ?? new Set()
        set.add(handler)
        listeners.set(event, set)
        return () => set.delete(handler)
      },
    },
    dialog: {
      async confirm(title: string, options?: { detail?: string }) {
        confirms.push({ title, detail: options?.detail })
        return true
      },
    },
    store: {
      async get() {
        return null
      },
      async set() {},
    },
    app: { shell: { async open() {} } },
    win: { async open() { return {} } },
}

;(globalThis as { window?: unknown }).window = { tiny: fakeTiny }
;(globalThis as { tiny?: unknown }).tiny = fakeTiny

// The store's dev logger prints every dispatch; the test asserts on state.
const quiet = () => undefined
const spies = [
  vi.spyOn(console, 'log').mockImplementation(quiet),
  vi.spyOn(console, 'group').mockImplementation(quiet),
  vi.spyOn(console, 'groupCollapsed').mockImplementation(quiet),
  vi.spyOn(console, 'info').mockImplementation(quiet),
  vi.spyOn(console, 'debug').mockImplementation(quiet),
]
afterAll(() => {
  for (const spy of spies) spy.mockRestore()
})

const autopilot = await import('../src/lib/autopilot')
const { store } = await import('../src/store')
const { entitiesActions } = await import('../src/store/librarySlice')
const { makeAgentRun, makeProject, makeTask } = await import('../src/lib/tasks')

const state = () => store.getState()
const callsOf = (method: string) => calls.filter((call) => call.method === method)
const tick = async (times = 4) => {
  for (let index = 0; index < times; index += 1) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

let projectSeq = 0

/** A project with a local folder plus one card in Doing. */
function seedProject(options: { cards?: string[] } = {}) {
  projectSeq += 1
  const project = makeProject({
    title: `Autopilot ${projectSeq}`,
    repo: { kind: 'local', target: `/repo/p${projectSeq}` },
  })
  store.dispatch(entitiesActions.projectCreated(project))
  const taskIds = (options.cards ?? ['one']).map((name) => {
    const task = makeTask({ title: `${name} ${projectSeq}`, projectId: project.id, stage: 'doing' })
    store.dispatch(entitiesActions.taskCreated(task))
    return task.id
  })
  autopilot.loadAutopilot({ [project.id]: { prompt: '' } })
  return { project, taskIds }
}

const runFor = (taskId: string) =>
  Object.values(state().entities.agentRuns.entities).find(
    (run) => run && run.taskId === taskId && !run.deletedAt,
  )

beforeEach(() => {
  calls.length = 0
  confirms.length = 0
  seatSendOk = true
  seatWorkspace = null
  manifestOk = null
  runSeq = 0
  for (const set of listeners.values()) set.clear()
})

describe('autopilot: one drop, end to end', () => {
  it('starts a run, streams, and hands the card in for review on done', async () => {
    const { project, taskIds } = seedProject()
    const [taskId] = taskIds

    const runId = await autopilot.maybeStartAutopilot(taskId)
    expect(runId).toBe('seat_run_1')

    // the seat got the task URI prompt in the project's folder, on the task thread
    expect(callsOf('seat:send')).toHaveLength(1)
    expect(callsOf('seat:send')[0].params).toMatchObject({
      backend: 'pi',
      cwd: project.repo?.target,
      projectId: project.id,
    })
    expect(String((callsOf('seat:send')[0].params as { threadKey: string }).threadKey)).toContain(
      `task:${taskId}`,
    )

    // a running row + the prompt as a user message, and the UI shows it as running
    expect(runFor(taskId)).toMatchObject({ status: 'running', agentName: 'pi' })
    expect(state().ui.autopilotRunning[project.id]).toBe(taskId)
    emit({ runId: runId as string, kind: 'delta', text: 'working' })
    emit({ runId: runId as string, kind: 'tool', name: 'bash', status: 'start', summary: 'npm test' })
    emit({ runId: runId as string, kind: 'tool', name: 'bash', status: 'end', summary: 'npm test' })
    emit({
      runId: runId as string,
      kind: 'done',
      text: 'done: split the module',
      sessionId: 'sess-1',
      sessionPath: null,
      tools: [],
    })
    await tick()

    // the card is handed in (reviewAt), not completed, and the run is closed
    const task = state().entities.tasks.entities[taskId]
    expect(task?.reviewAt).toBeTruthy()
    expect(task?.status).toBe('open')
    expect(task?.stage).toBe('doing')
    expect(runFor(taskId)).toMatchObject({ status: 'ok', output: 'done: split the module' })
    expect(state().ui.autopilotRunning[project.id]).toBeUndefined()
    const finished = runFor(taskId)
    expect(finished?.verification).toMatchObject({
      source: 'run',
      diff: { files: 2, insertions: 5, deletions: 1 },
      manifest: {
        startSha: 'aaaaaaa',
        endSha: 'bbbbbbb',
        branch: 'main',
        cwd: project.repo?.target,
        dependencyDigest: 'sha256:abc123',
        toolCalls: [{ name: 'bash', total: 1, ok: 1, error: 0 }],
      },
    })
    // seat:manifest received the tracked tool events and the project cwd
    const manifestCall = callsOf('seat:manifest')[0]
    expect(manifestCall?.params).toMatchObject({
      runId: 'seat_run_1',
      cwd: project.repo?.target,
    })

  })

  it('runs in the backend-provided isolated worktree and records it on task and manifest', async () => {
    const { project, taskIds } = seedProject()
    const [taskId] = taskIds
    const task = state().entities.tasks.entities[taskId]
    const target = project.repo?.target ?? ''
    seatWorkspace = {
      mode: 'worktree',
      path: `${target}-run-seat_run_1`,
      branch: 'agent/run-seat_run_1',
      mainCwd: target,
      baseSha: 'aaaaaaa',
      baseBranch: 'main',
      mainDirtyBefore: false,
      cleanup: 'active',
      autoCommitted: false,
      rolledBackAt: null,
    }

    const runId = await autopilot.maybeStartAutopilot(taskId)
    expect(runId).toBe('seat_run_1')
    expect(callsOf('seat:send')[0].params).toMatchObject({
      isolate: true,
      label: task?.title,
      cwd: target,
    })
    expect(state().entities.tasks.entities[taskId]).toMatchObject({
      branch: 'agent/run-seat_run_1',
      worktree: seatWorkspace.path,
    })
    expect(state().ui.autopilotLive[project.id]?.workspace).toEqual({
      path: seatWorkspace.path,
      branch: 'agent/run-seat_run_1',
    })

    emit({
      runId: runId as string,
      kind: 'done',
      text: 'done in worktree',
      sessionId: null,
      sessionPath: null,
      tools: [],
    })
    await tick()

    expect(callsOf('seat:manifest')[0].params).toMatchObject({
      cwd: seatWorkspace.path,
      ok: true,
    })
    expect(manifestOk).toBe(true)
    expect(runFor(taskId)?.verification?.manifest).toMatchObject({
      cwd: seatWorkspace.path,
      branch: 'agent/run-seat_run_1',
      workspace: {
        mode: 'worktree',
        path: seatWorkspace.path,
        branch: 'agent/run-seat_run_1',
        cleanup: 'kept',
      },
    })
    expect(state().entities.tasks.entities[taskId]?.reviewAt).toBeTruthy()
  })

  it('passes ok=false to the manifest call for a failed worktree run', async () => {
    const { project, taskIds } = seedProject()
    const [taskId] = taskIds
    const target = project.repo?.target ?? ''
    seatWorkspace = {
      mode: 'worktree',
      path: `${target}-run-seat_run_1`,
      branch: 'agent/run-seat_run_1',
      mainCwd: target,
      baseSha: 'aaaaaaa',
      baseBranch: 'main',
      mainDirtyBefore: false,
      cleanup: 'active',
      autoCommitted: false,
      rolledBackAt: null,
    }
    const runId = await autopilot.maybeStartAutopilot(taskId)
    emit({ runId: runId as string, kind: 'error', message: 'stopped' })
    await tick()
    expect(callsOf('seat:manifest')[0].params).toMatchObject({
      cwd: seatWorkspace.path,
      ok: false,
    })
    expect(runFor(taskId)).toMatchObject({ status: 'error', error: 'stopped' })
    expect(runFor(taskId)?.verification?.manifest?.workspace?.cleanup).toBe('kept')
    expect(state().entities.tasks.entities[taskId]?.reviewAt).toBeFalsy()
  })

  it('closes the run with an error when the seat refuses to start', async () => {
    const { taskIds } = seedProject()
    seatSendOk = false
    const started = await autopilot.maybeStartAutopilot(taskIds[0])
    expect(started).toBeNull()
    expect(runFor(taskIds[0])).toMatchObject({ status: 'error', error: 'no seat' })
  })

  it('does not start a second run for the same card', async () => {
    const { taskIds } = seedProject()
    await autopilot.maybeStartAutopilot(taskIds[0])
    expect(await autopilot.maybeStartAutopilot(taskIds[0])).toBeNull()
    expect(callsOf('seat:send')).toHaveLength(1)
  })

  it('asks only for cards that are still in Doing and not handed in', async () => {
    const done = makeTask({ title: 'already done', stage: 'done' })
    store.dispatch(entitiesActions.taskCreated(done))
    expect(await autopilot.maybeStartAutopilot(done.id)).toBeNull()
    expect(callsOf('seat:send')).toHaveLength(0)
  })
})

describe('autopilot: queue', () => {
  it('runs one card per project and starts the queue in FIFO order', async () => {
    const { project, taskIds } = seedProject({ cards: ['a', 'b', 'c'] })
    const [first, second, third] = taskIds

    const firstRun = await autopilot.maybeStartAutopilot(first)
    expect(firstRun).toBe('seat_run_1')

    expect(await autopilot.maybeStartAutopilot(second)).toBeNull()
    expect(await autopilot.maybeStartAutopilot(third)).toBeNull()
    expect(state().ui.autopilotQueue[project.id]).toEqual([second, third])
    expect(callsOf('seat:send')).toHaveLength(1)

    emit({
      runId: firstRun as string,
      kind: 'done',
      text: 'first',
      sessionId: null,
      sessionPath: null,
      tools: [],
    })
    await tick()

    // the second card starts by itself; the third keeps waiting
    expect(callsOf('seat:send')).toHaveLength(2)
    expect(runFor(second)?.status).toBe('running')
    expect(state().ui.autopilotQueue[project.id]).toEqual([third])

    emit({
      runId: 'seat_run_2',
      kind: 'done',
      text: 'second',
      sessionId: null,
      sessionPath: null,
      tools: [],
    })
    await tick()
    expect(callsOf('seat:send')).toHaveLength(3)
    expect(runFor(third)?.status).toBe('running')
    expect(state().ui.autopilotQueue[project.id]).toBeUndefined()
  })

  it('refuses a drop that would exceed the queue limit', async () => {
    const { project, taskIds } = seedProject({
      cards: ['run', 'q1', 'q2', 'q3', 'q4', 'q5', 'overflow'],
    })
    const [running, ...rest] = taskIds
    await autopilot.maybeStartAutopilot(running)
    for (const taskId of rest.slice(0, autopilot.AUTOPILOT_QUEUE_LIMIT)) {
      await autopilot.maybeStartAutopilot(taskId)
    }
    expect(state().ui.autopilotQueue[project.id]).toHaveLength(autopilot.AUTOPILOT_QUEUE_LIMIT)

    const overflow = rest[autopilot.AUTOPILOT_QUEUE_LIMIT]
    expect(await autopilot.maybeStartAutopilot(overflow)).toBeNull()
    expect(state().ui.autopilotQueue[project.id]).not.toContain(overflow)
    expect(runFor(overflow)).toBeUndefined()
  })
})

describe('autopilot: stopping a run', () => {
  it('stops the seat, closes the run, and lets the queue move on', async () => {
    const { project, taskIds } = seedProject({ cards: ['first', 'second'] })
    const [first, second] = taskIds
    const runId = await autopilot.maybeStartAutopilot(first)
    expect(await autopilot.maybeStartAutopilot(second)).toBeNull()
    expect(state().ui.autopilotQueue[project.id]).toEqual([second])

    expect(autopilot.stopAutopilot(project.id)).toBe(true)
    // only the seat has a process to close — and it carries that task's thread
    expect(callsOf('seat:stop')).toHaveLength(1)
    expect(callsOf('seat:stop')[0].params).toMatchObject({ threadKey: expect.stringContaining(first) })
    // stopping is a request: the run ends when the seat reports back
    expect(runFor(first)?.status).toBe('running')

    emit({ runId: runId as string, kind: 'error', message: '已停止' })
    await tick()

    expect(runFor(first)?.status).toBe('error')
    expect(runFor(first)?.error).toBe('已停止')
    // a stopped card is not handed in for review, and it is not retried
    expect(state().entities.tasks.entities[first]?.reviewAt).toBeFalsy()
    expect(state().ui.autopilotRunning[project.id]).toBe(second)
    expect(callsOf('seat:send')).toHaveLength(2)
    expect(runFor(second)?.status).toBe('running')
  })

  it('says nothing ran when the project has no run in flight', () => {
    const { project } = seedProject()
    expect(autopilot.stopAutopilot(project.id)).toBe(false)
    expect(callsOf('seat:stop')).toHaveLength(0)
    // an agent executor has no process to close, so it is still "running" there
    expect(autopilot.stopAutopilot('proj_missing')).toBe(false)
  })
})

describe('autopilot: recovery after a restart', () => {
  it('marks a leftover running row as interrupted and lets the card run again', async () => {
    const { taskIds } = seedProject()
    const stale = makeAgentRun({
      agentName: 'pi',
      taskId: taskIds[0],
      prompt: 'from the previous session',
      status: 'running',
    })
    store.dispatch(entitiesActions.runStarted(stale))

    // before the marker, that leftover row blocks the card
    expect(await autopilot.maybeStartAutopilot(taskIds[0])).toBeNull()

    expect(autopilot.markInterruptedRuns()).toBeGreaterThanOrEqual(1)
    const marked = state().entities.agentRuns.entities[stale.id]
    expect(marked?.status).toBe('error')
    expect(marked?.error).toContain('interrupted')

    expect(await autopilot.maybeStartAutopilot(taskIds[0])).toBe('seat_run_1')
  })
})

describe('autopilot: permission gate', () => {
  it('asks the human and answers the seat with their choice', async () => {
    const { taskIds } = seedProject()
    const runId = await autopilot.maybeStartAutopilot(taskIds[0])

    emit({
      runId: runId as string,
      kind: 'permission',
      requestId: 'req-7',
      title: 'Allow bash?',
      message: 'rm -rf build',
    })
    await tick()

    expect(confirms).toHaveLength(1)
    expect(confirms[0]).toMatchObject({ title: 'Allow bash?', detail: 'rm -rf build' })
    const answer = callsOf('seat:respond')
    expect(answer).toHaveLength(1)
    expect(answer[0].params).toMatchObject({ requestId: 'req-7', allow: true })
    // the run is still in flight: a gate is not an end
    expect(runFor(taskIds[0])?.status).toBe('running')
  })
})

describe('autopilot: what the card shows while it works', () => {
  it('mirrors who started and when, and never the streamed text', async () => {
    const { project, taskIds } = seedProject()
    const [taskId] = taskIds

    const runId = await autopilot.maybeStartAutopilot(taskId)
    const live = state().ui.autopilotLive[project.id]
    expect(live).toMatchObject({ taskId, executor: 'pi' })
    expect(live?.startedAt).toBeGreaterThan(0)

    // specifics stay in the chat: tool calls and deltas do not touch the mirror
    const before = state().ui.autopilotLive[project.id]
    emit({ runId: runId as string, kind: 'tool', name: 'bash', status: 'start', summary: 'node --test' })
    emit({ runId: runId as string, kind: 'delta', text: 'writing src/math.mjs' })
    expect(state().ui.autopilotLive[project.id]).toBe(before)

    // finishing clears the strip: a review card must not keep a clock, and the
    // dock gets a bubble naming the card instead of a toast that vanishes
    emit({ runId: runId as string, kind: 'done', text: 'done', sessionId: null, sessionPath: null, tools: [] })
    await tick()
    expect(state().ui.autopilotLive[project.id]).toBeUndefined()
    expect(state().ui.autopilotFailures[taskId]).toBeUndefined()
    expect(state().ui.autopilotBubble).toMatchObject({ taskId, ok: true })
  })

  it('mirrors the binding into the store so the header and dock can read it', () => {
    const { project } = seedProject()
    expect(state().ui.autopilotConfigs[project.id]).toEqual({ prompt: '' })
    autopilot.loadAutopilot({})
    expect(state().ui.autopilotConfigs).toEqual({})
  })

  it('keeps the failure on the card after a stopped run', async () => {
    const { project, taskIds } = seedProject()
    const [taskId] = taskIds

    const runId = await autopilot.maybeStartAutopilot(taskId)
    emit({ runId: runId as string, kind: 'error', message: '超时（300 秒没有结束）' })
    await tick()

    expect(state().ui.autopilotLive[project.id]).toBeUndefined()
    expect(state().ui.autopilotFailures[taskId]).toBe('超时（300 秒没有结束）')
    expect(state().ui.autopilotBubble).toMatchObject({ taskId, ok: false })

    // the next run on the same card clears the old error first
    const again = await autopilot.maybeStartAutopilot(taskId)
    expect(state().ui.autopilotFailures[taskId]).toBeUndefined()
    expect(again).toBeTruthy()
  })
})
