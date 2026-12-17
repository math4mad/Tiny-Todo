import { describe, expect, it } from 'vitest'
import {
  AUTOPILOT_QUEUE_LIMIT,
  autopilotFor,
  decideAutopilot,
  defaultPrompt,
  loadAutopilot,
  markStaleRuns,
  setAutopilotPrompt,
} from '../src/lib/autopilot'
import { makeAgentRun } from '../src/lib/tasks'
import { store } from '../src/store'
import { entitiesActions } from '../src/store/librarySlice'
import { SEAT_RUN_STALE_MS } from '../src/shared/execution'

describe('defaultPrompt', () => {
  const prompt = defaultPrompt('tiny-todo://projects/tinytodo/tasks/task_1')

  it('names the card and points at the project contract', () => {
    expect(prompt).toContain('tiny-todo://projects/tinytodo/tasks/task_1')
    expect(prompt).toContain('AGENTS.MD')
    expect(prompt).toContain('Stage/init.md')
  })

  it('asks for the run to be recorded on the card', () => {
    expect(prompt).toContain('update_task')
    expect(prompt).toContain('commit')
    expect(prompt).toContain('不确定')
  })
})

describe('setAutopilotPrompt', () => {
  it('keeps the seat and stores the trimmed prompt', async () => {
    loadAutopilot({ proj_a: { seat: 'pi', prompt: '' } })
    const next = await setAutopilotPrompt('proj_a', '  只改文档  ')
    expect(next).toEqual({ prompt: '只改文档' })
    expect(autopilotFor('proj_a')?.prompt).toBe('只改文档')
  })

  it('keeps an empty prompt — that means the default template', async () => {
    loadAutopilot({ proj_b: { seat: 'pi', prompt: 'custom' } })
    await setAutopilotPrompt('proj_b', '   ')
    expect(autopilotFor('proj_b')).toEqual({ prompt: '' })
  })

  it('does nothing for a project without a binding', async () => {
    loadAutopilot({})
    expect(await setAutopilotPrompt('proj_c', 'hello')).toBeNull()
    expect(autopilotFor('proj_c')).toBeNull()
  })
})

describe('markStaleRuns', () => {
  it('sweeps a running row past the backend timeout, and only that one', () => {
    const now = Date.now()
    const stale = makeAgentRun({
      prompt: 'p',
      status: 'running',
      startedAt: new Date(now - SEAT_RUN_STALE_MS - 1_000).toISOString(),
    })
    const fresh = makeAgentRun({
      prompt: 'p',
      status: 'running',
      startedAt: new Date(now - 60_000).toISOString(),
    })
    const done = makeAgentRun({ prompt: 'p', status: 'ok', startedAt: new Date(now - SEAT_RUN_STALE_MS * 3).toISOString() })
    store.dispatch(entitiesActions.runStarted(stale))
    store.dispatch(entitiesActions.runStarted(fresh))
    store.dispatch(entitiesActions.runStarted(done))

    expect(markStaleRuns(now)).toBe(1)
    const runs = store.getState().entities.agentRuns.entities
    expect(runs[stale.id]?.status).toBe('error')
    expect(runs[stale.id]?.error).toContain('interrupted')
    expect(runs[fresh.id]?.status).toBe('running')
    expect(runs[done.id]?.status).toBe('ok')
  })
})

describe('loadAutopilot', () => {
  it('migrates a Stage 39 pi seat binding', () => {
    loadAutopilot({ proj_legacy: { seat: 'pi', prompt: 'keep me' } })
    expect(autopilotFor('proj_legacy')).toEqual({ prompt: 'keep me' })
  })

  it('keeps the pi executor and drops bindings for other providers', () => {
    loadAutopilot({
      proj_pi: { executor: 'seat:pi', prompt: 'ok' },
      proj_opencode: { executor: 'seat:opencode', prompt: '' },
      proj_agent: { executor: 'agent:agent_x', prompt: '' },
      proj_bad: { executor: 'nonsense', prompt: '' },
      proj_none: { prompt: 'no executor' },
    })
    expect(autopilotFor('proj_pi')).toEqual({ prompt: 'ok' })
    expect(autopilotFor('proj_opencode')).toBeNull()
    expect(autopilotFor('proj_agent')).toBeNull()
    expect(autopilotFor('proj_bad')).toBeNull()
    expect(autopilotFor('proj_none')).toEqual({ prompt: 'no executor' })
  })
})

describe('decideAutopilot', () => {
  it('defaults to a queue limit of five', () => {
    expect(AUTOPILOT_QUEUE_LIMIT).toBe(5)
  })

  it('starts when the project is idle', () => {
    expect(
      decideAutopilot({ taskRunning: false, taskQueued: false, projectRunning: false, queueLength: 0, limit: 5 }),
    ).toBe('start')
  })

  it('queues when the project is running and the queue has room', () => {
    expect(
      decideAutopilot({ taskRunning: false, taskQueued: false, projectRunning: true, queueLength: 2, limit: 5 }),
    ).toBe('queue')
  })

  it('drops when the queue is full', () => {
    expect(
      decideAutopilot({ taskRunning: false, taskQueued: false, projectRunning: true, queueLength: 5, limit: 5 }),
    ).toBe('drop')
  })

  it('skips a task that is already running', () => {
    expect(
      decideAutopilot({ taskRunning: true, taskQueued: false, projectRunning: true, queueLength: 0, limit: 5 }),
    ).toBe('skip')
  })

  it('skips a task that is already queued', () => {
    expect(
      decideAutopilot({ taskRunning: false, taskQueued: true, projectRunning: true, queueLength: 1, limit: 5 }),
    ).toBe('skip')
  })
})
