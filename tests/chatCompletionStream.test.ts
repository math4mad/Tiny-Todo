import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatCompletion } from '../backend/dispatch'
import type { AgentModel, AgentProvider } from '../src/shared/types'

const provider = {
  id: 'provider_1',
  name: 'Test',
  kind: 'openai-compatible',
  baseURL: 'https://example.test/v1',
  apiKeyEnv: 'TEST_API_KEY',
  apiKeyRequired: true,
  builtin: false,
  order: 1,
  createdAt: '2026-12-10T01:00:00.000Z',
  updatedAt: '2026-12-10T01:00:00.000Z',
  deletedAt: null,
} satisfies AgentProvider

const model = {
  id: 'provider_1/model-x',
  providerId: 'provider_1',
  providerModelId: 'model-x',
  label: 'Model X',
  billing: 'free',
  enabled: true,
  builtin: false,
  order: 1,
  createdAt: '2026-12-10T01:00:00.000Z',
  updatedAt: '2026-12-10T01:00:00.000Z',
  deletedAt: null,
} satisfies AgentModel

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('chatCompletion streaming / tool calls', () => {
  it('parses SSE deltas and accumulated tool calls', async () => {
    const encoder = new TextEncoder()
    const chunks = [
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"lo","tool_calls":[{"index":0,"id":"call_1","function":{"name":"list_tasks","arguments":"{\\"project\\":\\"tiny"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"}"}}]}}]}\n\n',
      'data: [DONE]\n\n',
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
            controller.close()
          },
        })
        return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } })
      }),
    )
    const deltas: string[] = []
    const result = await chatCompletion(
      provider,
      model,
      'test',
      [{ role: 'user', content: 'hi' }],
      5000,
      { stream: true, onDelta: (delta) => deltas.push(delta), tools: [{ type: 'function' }] },
    )
    expect(result.ok).toBe(true)
    expect(result.text).toBe('Hello')
    expect(deltas).toEqual(['Hel', 'lo'])
    expect(result.toolCalls).toEqual([
      {
        id: 'call_1',
        type: 'function',
        function: { name: 'list_tasks', arguments: '{"project":"tiny"}' },
      },
    ])
  })

  it('falls back to plain JSON when a provider ignores stream:true', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Plain answer' } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    const deltas: string[] = []
    const result = await chatCompletion(
      provider,
      model,
      'test',
      [{ role: 'user', content: 'hi' }],
      5000,
      { stream: true, onDelta: (delta) => deltas.push(delta) },
    )
    expect(result.ok).toBe(true)
    expect(result.text).toBe('Plain answer')
    expect(deltas).toEqual(['Plain answer'])
  })

  it('parses non-streaming tool_calls from the response body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    { id: 'call_2', type: 'function', function: { name: 'get_task', arguments: '{"id":"t1"}' } },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    )
    const result = await chatCompletion(provider, model, 'test', [{ role: 'user', content: 'hi' }])
    expect(result.ok).toBe(true)
    expect(result.toolCalls).toEqual([
      { id: 'call_2', type: 'function', function: { name: 'get_task', arguments: '{"id":"t1"}' } },
    ])
  })
})
