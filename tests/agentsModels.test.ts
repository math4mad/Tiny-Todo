import { afterEach, describe, expect, it, vi } from 'vitest'
import { listProviderModels, testModel } from '../backend/agents'
import type { AgentModel, AgentProvider } from '../src/shared/types'

const provider: AgentProvider = {
  id: 'deepseek',
  name: 'DeepSeek',
  kind: 'openai-compatible',
  baseURL: 'https://api.example.com/v1/',
  apiKeyEnv: 'DEEPSEEK_API_KEY',
  apiKeyRequired: true,
  builtin: false,
  order: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
}

const model: AgentModel = {
  id: 'deepseek/deepseek-chat',
  providerId: 'deepseek',
  providerModelId: 'deepseek-chat',
  label: 'DeepSeek Chat',
  billing: 'paid',
  enabled: true,
  builtin: true,
  order: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
}

function stubTjs(env: Record<string, string> = {}) {
  vi.stubGlobal('tjs', {
    cwd: '/',
    env,
    stat: async () => {
      throw new Error('ENOENT')
    },
    readFile: async () => {
      throw new Error('ENOENT')
    },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('listProviderModels (agents:models)', () => {
  it('fails fast without a key and never calls fetch', async () => {
    stubTjs({})
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const result = await listProviderModels(provider, '/data', '/home')
    expect(result.ok).toBe(false)
    expect(result.errorCode).toBe('MISSING_API_KEY')
    expect(result.models).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('calls GET {baseURL}/models with the resolved key and returns only ids/owners', async () => {
    stubTjs({ DEEPSEEK_API_KEY: 'secret-key' })
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(url), init: init ?? {} })
        return new Response(
          JSON.stringify({
            data: [
              { id: 'm1', owned_by: 'owner-a' },
              { id: 'm1', owned_by: 'dup' },
              { bad: true },
              { id: 'm2' },
            ],
          }),
          { status: 200 },
        )
      }),
    )
    const result = await listProviderModels(provider, '/data', '/home')
    expect(result.ok).toBe(true)
    expect(result.models).toEqual([
      { id: 'm1', owned_by: 'owner-a' },
      { id: 'm2' },
    ])
    expect(calls[0].url).toBe('https://api.example.com/v1/models')
    expect(calls[0].init.method).toBe('GET')
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer secret-key')
    expect(JSON.stringify(result)).not.toContain('secret-key')
  })

  it('maps 401/403 to MISSING_API_KEY and network errors to PROVIDER_UNAVAILABLE', async () => {
    stubTjs({ DEEPSEEK_API_KEY: 'secret-key' })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('unauthorized', { status: 401 })),
    )
    expect((await listProviderModels(provider, '/data', '/home')).errorCode).toBe(
      'MISSING_API_KEY',
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('busy', { status: 503 })),
    )
    expect((await listProviderModels(provider, '/data', '/home')).errorCode).toBe(
      'PROVIDER_UNAVAILABLE',
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('fetch failed')
      }),
    )
    expect((await listProviderModels(provider, '/data', '/home')).errorCode).toBe(
      'PROVIDER_UNAVAILABLE',
    )
  })

  it('maps non-JSON / missing model arrays to MODEL_CALL_FAILED', async () => {
    stubTjs({ DEEPSEEK_API_KEY: 'secret-key' })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('not json', { status: 200 })),
    )
    expect((await listProviderModels(provider, '/data', '/home')).errorCode).toBe(
      'MODEL_CALL_FAILED',
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ nope: true }), { status: 200 })),
    )
    expect((await listProviderModels(provider, '/data', '/home')).errorCode).toBe(
      'MODEL_CALL_FAILED',
    )
  })
})

describe('testModel error code', () => {
  it('reports MISSING_API_KEY without opening a socket', async () => {
    stubTjs({})
    const probe = await testModel(provider, model, '/data', '/home')
    expect(probe.ok).toBe(false)
    expect(probe.errorCode).toBe('MISSING_API_KEY')
  })
})
