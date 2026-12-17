import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'

const hoisted = vi.hoisted(() => {
  const state: { library: ReturnType<typeof normalizeLibrary> | null; completion: unknown } = {
    library: null,
    completion: null,
  }
  return { state }
})

vi.mock('../backend/storage', () => ({
  currentLibrary: async () => hoisted.state.library,
  mutateLibrary: async (
    _app: unknown,
    mutate: (library: ReturnType<typeof normalizeLibrary>) => ReturnType<typeof normalizeLibrary>,
  ) => {
    hoisted.state.library = normalizeLibrary(mutate(hoisted.state.library!))
    return hoisted.state.library
  },
}))

vi.mock('../backend/dispatch', () => ({
  chatCompletion: async () => hoisted.state.completion,
}))

vi.mock('../backend/agents', () => ({
  loadEnv: async () => ({ values: { TEST_API_KEY: 'test' }, sources: [], origins: {} }),
  keyFor: () => ({ key: 'test', matchedEnv: 'TEST_API_KEY' }),
}))

import {
  applyAssistantPending,
  askAssistant,
  resetAssistantUndo,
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

const app = { paths: async () => ({ data: '/data', home: '/home' }) } as never

beforeEach(() => {
  hoisted.state.library = makeLibrary()
  hoisted.state.completion = {
    ok: true,
    status: 200,
    ms: 5,
    text: JSON.stringify({
      reply: 'Done.',
      actions: [{ kind: 'update_task', id: 'task_1', patch: { priority: 3 } }],
      needsConfirm: true,
    }),
    error: '',
    errorCode: null,
  }
  resetAssistantUndo()
})

describe('backend assistant', () => {
  it('returns validated actions and records an AgentRun', async () => {
    const result = await askAssistant(app, {
      text: '把 Ship it 设成高优先级',
      context: { today: NOW.slice(0, 10), view: { kind: 'today' }, projectId: 'proj_1' },
    })
    expect(result).toMatchObject({
      ok: true,
      reply: 'Done.',
      needsConfirm: true,
      model: 'Model X',
    })
    expect(result.actions).toEqual([
      { kind: 'update_task', id: 'task_1', patch: { priority: 3 } },
    ])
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

  it('returns NO_READY_MODEL when no provider key is available', async () => {
    hoisted.state.library = normalizeLibrary({
      ...makeLibrary(),
      agentModels: [],
      agents: [],
    })
    const result = await askAssistant(app, { text: 'hi' })
    expect(result).toEqual({ ok: false, error: 'NO_READY_MODEL' })
  })

  it('applies confirmed actions and undoes the last batch', async () => {
    const applied = await applyAssistantPending(app, {
      actions: [
        { kind: 'update_task', id: 'task_1', patch: { priority: 3 } },
        { kind: 'complete_task', id: 'task_1', completed: true },
      ],
    })
    expect(applied).toMatchObject({ ok: true, canUndo: true })
    expect(hoisted.state.library?.tasks[0]).toMatchObject({
      priority: 3,
      status: 'completed',
      stage: 'done',
    })

    const undone = await undoAssistant(app)
    expect(undone).toEqual({ ok: true })
    expect(hoisted.state.library?.tasks[0]).toMatchObject({
      priority: 0,
      status: 'open',
      stage: 'todo',
    })
    expect(await undoAssistant(app)).toEqual({ ok: false, error: 'NOTHING_TO_UNDO' })
  })

  it('rejects an invalid action without mutating the library', async () => {
    const before = hoisted.state.library
    const result = await applyAssistantPending(app, {
      actions: [{ kind: 'update_task', id: 'task_missing', patch: { title: 'x' } }],
    })
    expect(result).toMatchObject({ ok: false })
    expect(hoisted.state.library).toBe(before)
  })

  it('handles open_uri without a write', async () => {
    const applied = await applyAssistantPending(app, {
      actions: [{ kind: 'open_uri', uri: 'tiny-todo://today' }],
    })
    expect(applied).toEqual({
      ok: true,
      results: [{ kind: 'open_uri', ok: true, uri: 'tiny-todo://today' }],
      canUndo: false,
    })
  })
})
