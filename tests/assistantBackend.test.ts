import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'

type Script = (input: { runId: string; emit: (event: unknown) => void }) => unknown

const hoisted = vi.hoisted(() => ({
  state: {
    library: null as ReturnType<typeof normalizeLibrary> | null,
    calls: [] as { threadKey: string; cwd: string; text: string; policy?: string }[],
    scripts: [] as Script[],
    events: [] as { event: string; data: unknown }[],
    audits: [] as unknown[],
    store: {} as Record<string, unknown>,
    stopCalls: 0,
  },
}))

vi.mock('../backend/storage', () => ({
  currentLibrary: async () => hoisted.state.library,
  mutateLibrary: async (
    _app: unknown,
    mutate: (library: ReturnType<typeof normalizeLibrary>) => ReturnType<typeof normalizeLibrary>,
    options?: { source?: string },
  ) => {
    hoisted.state.library = normalizeLibrary(mutate(hoisted.state.library!))
    ;(hoisted.state.library as unknown as { __lastSource?: string }).__lastSource = options?.source
    return hoisted.state.library
  },
  recordAudit: (entry: unknown) => hoisted.state.audits.push(entry),
}))

vi.mock('../backend/seatRuntime', () => ({
  sendPi: (input: {
    threadKey: string
    cwd: string
    text: string
    runId: string
    emit: (event: unknown) => void
    policy?: string
  }) => {
    hoisted.state.calls.push({
      threadKey: input.threadKey,
      cwd: input.cwd,
      text: input.text,
      policy: input.policy,
    })
    const script = hoisted.state.scripts.shift()
    if (!script) throw new Error('no script queued')
    script({ runId: input.runId, emit: input.emit })
    return 'started'
  },
  respondPermission: () => true,
  stopSeat: () => {
    hoisted.state.stopCalls += 1
  },
}))

vi.mock('../backend/seatPrefs', () => ({
  saveSeatThreads: async () => undefined,
  seatPreferences: () => ({ models: { pi: 'pi/default' } }),
}))

vi.mock('../backend/hotkey', () => ({
  refreshAssistantHotkey: async () => ({ enabled: false, combo: '', registered: false, reason: 'disabled' }),
}))

import {
  ASSISTANT_THREAD,
  applyAssistantPending,
  askAssistant,
  quickAssistant,
  resetAssistantUndo,
  setAssistantSettings,
  stopAssistant,
  undoAssistant,
} from '../backend/assistant'

const T1 = '2026-12-10T01:00:00.000Z'
const NOW = '2026-12-17T03:00:00.000Z'

const makeLibrary = () =>
  normalizeLibrary({
    version: 15,
    projects: [
      {
        id: 'proj_1',
        key: 'tinytodo',
        title: 'TinyTodo',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    tasks: [
      {
        id: 'task_1',
        title: 'Ship it',
        status: 'open',
        stage: 'todo',
        projectId: 'proj_1',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
  })

const makeApp = () =>
  ({
    paths: async () => ({ data: '/data', home: '/home' }),
    push: (event: string, data: unknown) => {
      hoisted.state.events.push({ event, data })
    },
    store: {
      get: async (key: string) => hoisted.state.store[key] ?? null,
      set: async (key: string, value: unknown) => {
        hoisted.state.store[key] = value
        return true
      },
    },
  }) as unknown as TinyApp

const done = (text: string, runId: string, emit: (event: unknown) => void) =>
  emit({ runId, kind: 'done', text, sessionId: null, sessionPath: null, tools: [] })

beforeEach(() => {
  hoisted.state.library = makeLibrary()
  hoisted.state.calls = []
  hoisted.state.scripts = []
  hoisted.state.events = []
  hoisted.state.audits = []
  hoisted.state.store = {}
  hoisted.state.stopCalls = 0
  resetAssistantUndo()
})

describe('backend assistant (pi-only)', () => {
  it('runs the prompt through the pi seat, streams deltas and records an AgentRun', async () => {
    hoisted.state.scripts.push(({ runId, emit }) => {
      emit({ runId, kind: 'delta', text: 'Done.' })
      done(
        'Done.```assistant-actions\n[{"kind":"update_task","id":"task_1","patch":{"priority":3}}]\n```',
        runId,
        emit,
      )
    })
    const result = await askAssistant(makeApp(), {
      text: '把 Ship it 设成高优先级',
      context: { today: NOW.slice(0, 10), view: { kind: 'today' }, projectId: 'proj_1' },
      requestId: 'req_1',
    })
    expect(result).toMatchObject({
      ok: true,
      requestId: 'req_1',
      reply: 'Done.',
      needsConfirm: true,
      model: 'pi',
      steps: 1,
      toolRuns: 0,
    })
    expect(result.actions).toEqual([
      { kind: 'update_task', id: 'task_1', patch: { priority: 3 } },
    ])
    expect(hoisted.state.calls).toHaveLength(1)
    expect(hoisted.state.calls[0]).toMatchObject({
      threadKey: ASSISTANT_THREAD,
      cwd: '/data',
      policy: 'read',
    })
    expect(hoisted.state.calls[0].text).toContain('Tiny-Todo')
    expect(hoisted.state.calls[0].text).toContain('把 Ship it 设成高优先级')
    expect(
      hoisted.state.events.some(
        (entry) =>
          entry.event === 'assistant:event' &&
          (entry.data as { kind?: string }).kind === 'delta',
      ),
    ).toBe(true)
    expect(hoisted.state.library?.agentRuns).toHaveLength(1)
    expect(hoisted.state.library?.agentRuns[0]).toMatchObject({
      agentId: 'pi',
      agentName: 'pi',
      modelId: 'pi/default',
      taskId: null,
      projectId: 'proj_1',
      status: 'ok',
      output: 'Done.',
    })
  })

  it('surfaces a pi error and records the failed run', async () => {
    hoisted.state.scripts.push(({ runId, emit }) => {
      emit({ runId, kind: 'error', message: 'pi exploded' })
    })
    const result = await askAssistant(makeApp(), { text: 'hi', requestId: 'req_err' })
    expect(result).toMatchObject({ ok: false, code: 'MODEL_CALL_FAILED', error: 'pi exploded' })
    expect(hoisted.state.library?.agentRuns[0]).toMatchObject({
      status: 'error',
      error: 'pi exploded',
    })
  })

  it('honours disabled and allowWrites=false settings', async () => {
    const app = makeApp()
    await setAssistantSettings(app, { enabled: false })
    expect(await askAssistant(app, { text: 'hi' })).toMatchObject({ ok: false, code: 'DISABLED' })
    expect(hoisted.state.calls).toHaveLength(0)

    await setAssistantSettings(app, { enabled: true, allowWrites: false })
    hoisted.state.scripts.push(({ runId, emit }) =>
      done('好的```assistant-actions\n[{"kind":"create_task","title":"Blocked"}]\n```', runId, emit),
    )
    const result = await askAssistant(app, { text: 'add a task' })
    expect(result).toMatchObject({ ok: true, actions: [], needsConfirm: false })
    expect(result.rejected).toContain('write actions disabled')
    expect(
      await applyAssistantPending(app, {
        actions: [{ kind: 'create_task', title: 'Nope' }],
      }),
    ).toMatchObject({ ok: false, error: 'WRITE_DISABLED' })
  })

  it('stops an in-flight request through stopAssistant', async () => {
    let emitRef: ((event: unknown) => void) | null = null
    hoisted.state.scripts.push(({ runId, emit }) => {
      emitRef = emit
      hoisted.state.events.push({ event: 'pending', data: runId })
    })
    const promise = askAssistant(makeApp(), { text: 'slow', requestId: 'req_stop' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(stopAssistant('req_stop')).toEqual({ ok: true })
    expect(stopAssistant('missing')).toEqual({ ok: false })
    // Simulate the pi runtime reporting the stopped process.
    emitRef?.({ runId: 'req_stop', kind: 'error', message: '已停止' })
    expect(await promise).toMatchObject({ ok: false, code: 'CANCELED' })
    expect(hoisted.state.stopCalls).toBeGreaterThanOrEqual(1)
  })

  it('answers dock quick commands through the same pi seat', async () => {
    hoisted.state.scripts.push(({ runId, emit }) => done('2 tasks overdue', runId, emit))
    expect(await quickAssistant(makeApp(), { prompt: 'overdue?' })).toEqual({
      ok: true,
      text: '2 tasks overdue',
    })
    expect(hoisted.state.calls[0].text).toBe('overdue?')
  })

  it('applies confirmed actions with audit, supports a multi-batch undo stack', async () => {
    const app = makeApp()
    const first = await applyAssistantPending(app, {
      actions: [{ kind: 'update_task', id: 'task_1', patch: { priority: 3 } }],
    })
    expect(first).toMatchObject({ ok: true, canUndo: true })
    const second = await applyAssistantPending(app, {
      actions: [{ kind: 'complete_task', id: 'task_1', completed: true }],
    })
    expect(second).toMatchObject({ ok: true, canUndo: true })
    expect(hoisted.state.library?.tasks[0]).toMatchObject({
      priority: 3,
      status: 'completed',
      stage: 'done',
    })
    expect(
      hoisted.state.audits.some(
        (entry) => (entry as { action: string }).action === 'assistant.update_task',
      ),
    ).toBe(true)
    expect(
      hoisted.state.library &&
        (hoisted.state.library as unknown as { __lastSource?: string }).__lastSource,
    ).toBe('assistant')

    const undone1 = await undoAssistant(app)
    expect(undone1).toMatchObject({ ok: true, canUndo: true })
    expect(hoisted.state.library?.tasks[0]).toMatchObject({
      priority: 3,
      status: 'open',
      stage: 'todo',
    })
    const undone2 = await undoAssistant(app)
    expect(undone2).toMatchObject({ ok: true, canUndo: false })
    expect(hoisted.state.library?.tasks[0]).toMatchObject({ priority: 0 })
    expect(
      hoisted.state.audits.some((entry) => (entry as { action: string }).action === 'assistant.undo'),
    ).toBe(true)
    expect(await undoAssistant(app)).toMatchObject({ ok: false, error: 'NOTHING_TO_UNDO' })
  })

  it('rejects an invalid action without mutating the library', async () => {
    const before = hoisted.state.library
    const result = await applyAssistantPending(makeApp(), {
      actions: [{ kind: 'update_task', id: 'task_missing', patch: { title: 'x' } }],
    })
    expect(result).toMatchObject({ ok: false })
    expect(hoisted.state.library).toBe(before)
  })

  it('handles open_uri without a write', async () => {
    const applied = await applyAssistantPending(makeApp(), {
      actions: [{ kind: 'open_uri', uri: 'tiny-todo://today' }],
    })
    expect(applied).toMatchObject({
      ok: true,
      results: [{ kind: 'open_uri', ok: true, uri: 'tiny-todo://today' }],
      canUndo: false,
    })
  })
})
