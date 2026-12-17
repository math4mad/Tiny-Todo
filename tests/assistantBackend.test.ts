import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'

const hoisted = vi.hoisted(() => ({
  state: {
    library: null as ReturnType<typeof normalizeLibrary> | null,
    calls: [] as { messages: unknown; options: unknown }[],
    completions: [] as unknown[],
    events: [] as { event: string; data: unknown }[],
    audits: [] as unknown[],
    store: {} as Record<string, unknown>,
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

vi.mock('../backend/dispatch', () => ({
  chatCompletion: async (
    _provider: unknown,
    _model: unknown,
    _key: unknown,
    messages: unknown,
    _timeout: unknown,
    options?: { onDelta?: (text: string) => void; signal?: AbortSignal; tools?: unknown[] },
  ) => {
    hoisted.state.calls.push({
      messages: JSON.parse(JSON.stringify(messages)),
      options: {
        toolNames: Array.isArray(options?.tools)
          ? (options!.tools as { function?: { name?: string } }[]).map((tool) => tool.function?.name)
          : null,
        signal: Boolean(options?.signal),
      },
    })
    const next = hoisted.state.completions.shift()
    if (next === undefined) throw new Error('no completion queued')
    if (typeof next === 'function') {
      return await (next as (options: typeof options, messages: unknown) => Promise<unknown>)(
        options,
        messages,
      )
    }
    const result = next as { text?: string }
    if (result.text && options?.onDelta) options.onDelta(result.text)
    return next
  },
}))

vi.mock('../backend/agents', () => ({
  loadEnv: async () => ({ values: { TEST_API_KEY: 'test' }, sources: [], origins: {} }),
  keyFor: () => ({ key: 'test', matchedEnv: 'TEST_API_KEY' }),
}))

import {
  applyAssistantPending,
  askAssistant,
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
    agentProviders: [
      {
        id: 'provider_1',
        name: 'Test',
        kind: 'openai-compatible',
        baseURL: 'https://example.test/v1',
        apiKeyEnv: 'TEST_API_KEY',
        apiKeyRequired: true,
        builtin: false,
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    agentModels: [
      {
        id: 'model_1',
        providerId: 'provider_1',
        providerModelId: 'model-x',
        label: 'Model X',
        billing: 'free',
        enabled: true,
        builtin: false,
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    agents: [
      {
        id: 'agent_1',
        name: 'Owly',
        role: 'summarizer',
        taskType: 'decision',
        modelId: 'provider_1/model-x',
        systemPrompt: 'be helpful',
        mcpServerIds: [],
        enabled: true,
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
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

const completion = (text: string, toolCalls: unknown[] = []) => ({
  ok: true,
  status: 200,
  ms: 5,
  text,
  toolCalls,
  error: '',
  errorCode: null,
})

beforeEach(() => {
  hoisted.state.library = makeLibrary()
  hoisted.state.calls = []
  hoisted.state.completions = []
  hoisted.state.events = []
  hoisted.state.audits = []
  hoisted.state.store = {}
  resetAssistantUndo()
})

describe('backend assistant (P1)', () => {
  it('returns valid actions, streams deltas and records an AgentRun', async () => {
    hoisted.state.completions.push(
      completion(
        'Done.```assistant-actions\n[{"kind":"update_task","id":"task_1","patch":{"priority":3}}]\n```',
      ),
    )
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
      model: 'Model X',
      steps: 1,
      toolRuns: 0,
    })
    expect(result.actions).toEqual([
      { kind: 'update_task', id: 'task_1', patch: { priority: 3 } },
    ])
    expect(hoisted.state.events.some((entry) => entry.event === 'assistant:event')).toBe(true)
    expect(hoisted.state.calls[0].options).toMatchObject({ signal: true })
    expect(hoisted.state.calls[0].options).toMatchObject({
      toolNames: expect.arrayContaining(['list_tasks', 'get_task']),
    })
    expect(hoisted.state.calls[0].options.toolNames).not.toContain('create_task')
    expect(hoisted.state.library?.agentRuns).toHaveLength(1)
    expect(hoisted.state.library?.agentRuns[0]).toMatchObject({
      agentId: 'agent_1',
      agentName: 'Owly',
      taskType: 'plan',
      taskId: null,
      projectId: 'proj_1',
      status: 'ok',
      output: 'Done.',
    })
  })

  it('runs a read-only tool loop and feeds the tool result back to the model', async () => {
    hoisted.state.completions.push(
      completion('', [
        {
          id: 'call_1',
          type: 'function',
          function: { name: 'list_tasks', arguments: '{"project":"tinytodo"}' },
        },
      ]),
      completion('You have one task.```assistant-actions\n[]\n```'),
    )
    const result = await askAssistant(makeApp(), {
      text: '列出 TinyTodo 的任务',
      context: { today: NOW.slice(0, 10), view: { kind: 'project', id: 'proj_1' } },
      history: [{ role: 'user', text: '上一轮问题' }, { role: 'assistant', text: '上一轮回答' }],
    })
    expect(result).toMatchObject({ ok: true, steps: 2, toolRuns: 1, reply: 'You have one task.' })
    expect(hoisted.state.calls).toHaveLength(2)
    expect(JSON.stringify(hoisted.state.calls[0].messages)).toContain('上一轮问题')
    const secondMessages = hoisted.state.calls[1].messages as { role: string; content: string }[]
    const toolMessage = secondMessages.find((message) => message.role === 'tool')
    expect(toolMessage?.content).toContain('Ship it')
    const toolEvents = hoisted.state.events
      .map((entry) => entry.data as { kind?: string; tool?: { name?: string; status?: string } })
      .filter((event) => event.kind === 'tool')
    expect(toolEvents.some((event) => event.tool?.status === 'start')).toBe(true)
    expect(toolEvents.some((event) => event.tool?.status === 'end')).toBe(true)
  })

  it('forces a tools-free final answer when maxSteps is reached', async () => {
    await setAssistantSettings(makeApp(), { maxSteps: 1 })
    hoisted.state.completions.push(
      completion('', [
        { id: 'call_1', type: 'function', function: { name: 'list_tasks', arguments: '{}' } },
      ]),
      completion('Final summary'),
    )
    const result = await askAssistant(makeApp(), { text: 'check', requestId: 'req_max' })
    expect(result).toMatchObject({ ok: true, steps: 1, reply: 'Final summary' })
    expect(hoisted.state.calls).toHaveLength(2)
    expect((hoisted.state.calls[1].options as { toolNames: unknown }).toolNames).toBeNull()
  })

  it('honours disabled and allowWrites=false settings', async () => {
    const app = makeApp()
    await setAssistantSettings(app, { enabled: false })
    expect(await askAssistant(app, { text: 'hi' })).toMatchObject({ ok: false, code: 'DISABLED' })
    expect(hoisted.state.calls).toHaveLength(0)

    await setAssistantSettings(app, { enabled: true, allowWrites: false })
    hoisted.state.completions.push(
      completion(
        '好的```assistant-actions\n[{"kind":"create_task","title":"Blocked"}]\n```',
      ),
    )
    const result = await askAssistant(app, { text: 'add a task' })
    expect(result).toMatchObject({ ok: true, actions: [], needsConfirm: false })
    expect(result.rejected).toContain('write actions disabled')
    expect(await applyAssistantPending(app, {
      actions: [{ kind: 'create_task', title: 'Nope' }],
    })).toMatchObject({ ok: false, error: 'WRITE_DISABLED' })
  })

  it('returns NO_READY_MODEL when no provider key is available', async () => {
    hoisted.state.library = normalizeLibrary({ ...makeLibrary(), agentModels: [], agents: [] })
    const result = await askAssistant(makeApp(), { text: 'hi' })
    expect(result).toMatchObject({ ok: false, error: 'NO_READY_MODEL' })
  })

  it('stops an in-flight request through stopAssistant', async () => {
    hoisted.state.completions.push(
      (options: { signal?: AbortSignal } | undefined) =>
        new Promise((resolve) => {
          const signal = options?.signal
          const finish = () =>
            resolve({
              ok: false,
              status: 0,
              ms: 1,
              text: '',
              error: 'Canceled by user',
              errorCode: signal?.aborted ? 'CANCELED' : 'TIMEOUT',
            })
          if (signal?.aborted) return finish()
          signal?.addEventListener('abort', finish, { once: true })
          setTimeout(finish, 500)
        }),
    )
    const promise = askAssistant(makeApp(), { text: 'slow', requestId: 'req_stop' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(stopAssistant('req_stop')).toEqual({ ok: true })
    expect(stopAssistant('missing')).toEqual({ ok: false })
    expect(await promise).toMatchObject({ ok: false, code: 'CANCELED' })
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
