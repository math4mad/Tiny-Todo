import { describe, expect, it, vi } from 'vitest'
import {
  PROVIDER_DEFAULTS,
  chatWithProvider,
  resolveTarget,
  type ModelTarget,
} from '../backend/modelGateway'

/** 构造一个最小的 fetch Response。 */
function jsonResponse(status: number, body: unknown): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
  } as unknown as Response
}

function target(overrides: Partial<ModelTarget> = {}): ModelTarget {
  return {
    provider: 'openrouter',
    baseURL: 'https://openrouter.test/v1',
    apiKey: 'secret',
    model: 'test-model',
    ...overrides,
  }
}

describe('resolveTarget', () => {
  it('openrouter 优先使用 overrides，其次环境变量，最后默认值', () => {
    const fromEnv = resolveTarget('openrouter', {
      OPENROUTER_API_KEY: 'env-key',
      OPENROUTER_BASE_URL: 'https://env.test/v1',
      OPENROUTER_MODEL: 'env-model',
    })
    expect(fromEnv).toEqual({
      provider: 'openrouter',
      baseURL: 'https://env.test/v1',
      apiKey: 'env-key',
      model: 'env-model',
    })

    const overridden = resolveTarget(
      'openrouter',
      { OPENROUTER_API_KEY: 'env-key', OPENROUTER_MODEL: 'env-model' },
      { model: 'override-model', apiKey: null },
    )
    expect(overridden.model).toBe('override-model')
    expect(overridden.apiKey).toBeNull()
    expect(overridden.baseURL).toBe(PROVIDER_DEFAULTS.openrouter.baseURL)
  })

  it('ollama 无环境变量时使用本地默认值', () => {
    expect(resolveTarget('ollama', {})).toEqual({
      provider: 'ollama',
      baseURL: 'http://127.0.0.1:11434/v1',
      apiKey: null,
      model: 'ornith-1.5:9b',
    })
  })

  it('omlx 读取自己的环境变量', () => {
    expect(
      resolveTarget('omlx', {
        OMLX_API_KEY: 'omlx-key',
        OMLX_BASE_URL: 'http://127.0.0.1:9000/v1',
        OMLX_MODEL: 'local-model',
      }),
    ).toEqual({
      provider: 'omlx',
      baseURL: 'http://127.0.0.1:9000/v1',
      apiKey: 'omlx-key',
      model: 'local-model',
    })
  })
})

describe('chatWithProvider', () => {
  it('拼接 URL、映射参数并带上 openrouter 专属请求头', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} })
      return jsonResponse(200, {
        choices: [{ message: { content: '最终答案' } }],
        usage: { prompt_tokens: 11, completion_tokens: 7 },
      })
    }) as unknown as typeof fetch

    const response = await chatWithProvider(
      target({ baseURL: 'https://openrouter.test/v1/' }),
      {
        messages: [{ role: 'user', content: '你好' }],
        params: { temperature: 0.2, topP: 0.9, maxTokens: 64, stop: ['END'] },
      },
      { fetchImpl },
    )

    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://openrouter.test/v1/chat/completions')
    const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>
    expect(body).toMatchObject({
      model: 'test-model',
      messages: [{ role: 'user', content: '你好' }],
      stream: false,
      temperature: 0.2,
      top_p: 0.9,
      max_tokens: 64,
      stop: ['END'],
    })

    const headers = calls[0].init.headers as Record<string, string>
    expect(headers.authorization).toBe('Bearer secret')
    expect(headers['HTTP-Referer']).toBe('https://tinyjs.app')
    expect(headers['X-Title']).toBe('Todo')

    expect(response.ok).toBe(true)
    expect(response.text).toBe('最终答案')
    expect(response.usage).toEqual({ promptTokens: 11, completionTokens: 7 })
    expect(response.errorCode).toBeNull()
  })

  it('只传有值的参数，非 openrouter 不加专属头', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} })
      return jsonResponse(200, { choices: [{ message: { content: 'ok' } }] })
    }) as unknown as typeof fetch

    await chatWithProvider(
      target({ provider: 'ollama', baseURL: 'http://127.0.0.1:11434/v1', apiKey: null }),
      { messages: [{ role: 'user', content: 'hi' }], params: { temperature: 0, topP: undefined } },
      { fetchImpl },
    )

    const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>
    expect(body.temperature).toBe(0)
    expect('top_p' in body).toBe(false)
    expect('max_tokens' in body).toBe(false)
    expect('stop' in body).toBe(false)

    const headers = calls[0].init.headers as Record<string, string>
    expect(headers.authorization).toBeUndefined()
    expect(headers['HTTP-Referer']).toBeUndefined()
  })

  it.each([
    [401, 'MISSING_API_KEY'],
    [403, 'MISSING_API_KEY'],
    [429, 'PROVIDER_UNAVAILABLE'],
    [500, 'PROVIDER_UNAVAILABLE'],
    [400, 'MODEL_CALL_FAILED'],
  ])('HTTP %i 映射为 %s', async (status, errorCode) => {
    const fetchImpl = vi.fn(async () => jsonResponse(status, 'failed')) as unknown as typeof fetch
    const response = await chatWithProvider(target(), { messages: [] }, { fetchImpl })
    expect(response.ok).toBe(false)
    expect(response.status).toBe(status)
    expect(response.errorCode).toBe(errorCode)
    expect(response.error).toBe('failed')
  })

  it('超时映射为 TIMEOUT', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('The operation was aborted due to timeout')
    }) as unknown as typeof fetch

    const response = await chatWithProvider(target(), { messages: [] , timeoutMs: 10 }, { fetchImpl })
    expect(response.ok).toBe(false)
    expect(response.status).toBe(0)
    expect(response.errorCode).toBe('TIMEOUT')
  })

  it('普通网络错误映射为 MODEL_CALL_FAILED', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('fetch failed')
    }) as unknown as typeof fetch

    const response = await chatWithProvider(target(), { messages: [] }, { fetchImpl })
    expect(response.errorCode).toBe('MODEL_CALL_FAILED')
  })
})
