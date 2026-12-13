import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  beginChatRun,
  chatRunKey,
  finishChatRun,
  isChatRunning,
  runningChatKeys,
  stopChatRun,
} from '../backend/chatRuns'
import { chatCompletion } from '../backend/dispatch'
import type { AgentModel, AgentProvider } from '../src/shared/types'

const iso = () => new Date().toISOString()

const provider = {
  id: 'p',
  name: 'Provider',
  kind: 'openai',
  baseURL: 'https://api.example.com/v1',
  apiKeyEnv: 'P_KEY',
  apiKeyRequired: true,
  builtin: false,
  order: 0,
  createdAt: iso(),
  updatedAt: iso(),
  deletedAt: null,
} as unknown as AgentProvider

const model = {
  id: 'p/m',
  providerId: 'p',
  providerModelId: 'm',
  label: 'M',
  billing: 'free',
  enabled: true,
  builtin: false,
  order: 0,
  createdAt: iso(),
  updatedAt: iso(),
  deletedAt: null,
} as unknown as AgentModel

afterEach(() => {
  vi.unstubAllGlobals()
  for (const key of runningChatKeys()) stopChatRun(key)
})

describe('chat run registry', () => {
  it('refuses a second run for the same conversation', () => {
    const first = beginChatRun('task:t1')
    expect(first).not.toBeNull()
    expect(beginChatRun('task:t1')).toBeNull()
    expect(isChatRunning('task:t1')).toBe(true)
    // 不同线程互不影响
    expect(beginChatRun('project:p1')).not.toBeNull()
    if (first) finishChatRun(first)
    expect(isChatRunning('task:t1')).toBe(false)
  })

  it('finish only clears the handle it owns', () => {
    const first = beginChatRun('task:t1')
    stopChatRun('task:t1')
    const second = beginChatRun('task:t1')
    if (first) finishChatRun(first)
    // 旧句柄收尾不该把新的一轮清掉
    expect(isChatRunning('task:t1')).toBe(true)
    if (second) finishChatRun(second)
  })

  it('stop aborts the in-flight signal and releases the key', () => {
    const handle = beginChatRun('task:t1')
    expect(handle?.controller.signal.aborted).toBe(false)
    expect(stopChatRun('task:t1')).toBe(true)
    expect(handle?.controller.signal.aborted).toBe(true)
    expect(stopChatRun('task:t1')).toBe(false)
  })

  it('builds the same key for task and project scopes', () => {
    expect(chatRunKey({ taskId: 't1', projectId: 'p1' })).toBe('task:t1')
    expect(chatRunKey({ projectId: 'p1' })).toBe('project:p1')
  })
})

describe('chatCompletion overrides', () => {
  it('sends reasoning_effort only when an effort is given', async () => {
    const bodies: Record<string, unknown>[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        bodies.push(JSON.parse(init.body) as Record<string, unknown>)
        return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    await chatCompletion(provider, model, null, [], 5000)
    await chatCompletion(provider, model, null, [], 5000, { effort: 'high' })

    expect(bodies[0].reasoning_effort).toBeUndefined()
    expect(bodies[1]).toMatchObject({ model: 'm', reasoning_effort: 'high' })
  })

  it('reports a canceled call as CANCELED instead of a failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(new Error('The operation was aborted')))
          }),
      ),
    )

    const controller = new AbortController()
    const pending = chatCompletion(provider, model, null, [], 5000, {
      signal: controller.signal,
    })
    controller.abort()
    const result = await pending

    expect(result.ok).toBe(false)
    expect(result.errorCode).toBe('CANCELED')
    expect(result.error).toBe('Canceled by user')
  })
})
