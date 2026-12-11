import { describe, expect, it } from 'vitest'
import {
  AUTOPILOT_QUEUE_LIMIT,
  autopilotFor,
  decideAutopilot,
  defaultPrompt,
  loadAutopilot,
  setAutopilotPrompt,
} from '../src/lib/autopilot'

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
    expect(next).toEqual({ seat: 'pi', prompt: '只改文档' })
    expect(autopilotFor('proj_a')?.prompt).toBe('只改文档')
  })

  it('keeps an empty prompt — that means the default template', async () => {
    loadAutopilot({ proj_b: { seat: 'opencode', prompt: 'custom' } })
    await setAutopilotPrompt('proj_b', '   ')
    expect(autopilotFor('proj_b')).toEqual({ seat: 'opencode', prompt: '' })
  })

  it('does nothing for a project without a binding', async () => {
    loadAutopilot({})
    expect(await setAutopilotPrompt('proj_c', 'hello')).toBeNull()
    expect(autopilotFor('proj_c')).toBeNull()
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
