/**
 * 统一模型适配层。
 *
 * 三个 provider（OpenRouter / Ollama / oMLX）都走 OpenAI 兼容的
 * `/chat/completions`，差异只在默认地址、默认模型和少量请求头。这里把
 * 这些差异收敛到一个 `chatWithProvider`，上层 Agent 不需要关心 provider。
 */
import type { BlackboardModelParams, BlackboardProviderId } from '../src/shared/blackboard'

/** 一次模型调用的目标。 */
export interface ModelTarget {
  provider: BlackboardProviderId
  baseURL: string
  apiKey: string | null
  model: string
}

/** 统一消息格式。 */
export interface UnifiedMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/** 统一请求。 */
export interface UnifiedChatRequest {
  messages: UnifiedMessage[]
  params?: BlackboardModelParams
  timeoutMs?: number
}

/** 统一响应。 */
export interface UnifiedChatResponse {
  ok: boolean
  provider: BlackboardProviderId
  model: string
  status: number
  ms: number
  text: string
  error: string
  errorCode: string | null
  usage?: { promptTokens?: number; completionTokens?: number }
}

/** 从环境变量读取配置时的形状。 */
export interface GatewayEnv {
  OPENROUTER_API_KEY?: string
  OLLAMA_API_KEY?: string
  OMLX_API_KEY?: string
  OPENROUTER_BASE_URL?: string
  OLLAMA_BASE_URL?: string
  OMLX_BASE_URL?: string
  OPENROUTER_MODEL?: string
  OLLAMA_MODEL?: string
  OMLX_MODEL?: string
}

/** 各 provider 的默认地址与默认模型。 */
export const PROVIDER_DEFAULTS: Record<BlackboardProviderId, { baseURL: string; model: string }> = {
  openrouter: {
    baseURL: 'https://openrouter.ai/api/v1',
    model: 'liquid/lfm-3-1.7b:free',
  },
  ollama: {
    baseURL: 'http://127.0.0.1:11434/v1',
    model: 'ornith-1.5:9b',
  },
  omlx: {
    baseURL: 'http://127.0.0.1:8080/v1',
    model: 'mlx-community/Qwen2.5-3B-Instruct-4bit',
  },
}

const TIMEOUT_MS = 90_000
const TEXT_MAX_CHARS = 8_000

/** 把 HTTP 状态映射成上层可判断的错误码。 */
function mapStatus(status: number): string {
  if (status === 401 || status === 403) return 'MISSING_API_KEY'
  if (status === 429 || status >= 500) return 'PROVIDER_UNAVAILABLE'
  return 'MODEL_CALL_FAILED'
}

/**
 * 解析 provider 的最终调用目标。
 *
 * 优先级：显式 overrides > 环境变量 > 内置默认值。
 */
export function resolveTarget(
  provider: BlackboardProviderId,
  env: GatewayEnv,
  overrides: { model?: string; baseURL?: string; apiKey?: string | null } = {},
): ModelTarget {
  const defaults = PROVIDER_DEFAULTS[provider]
  const envKey =
    provider === 'openrouter'
      ? env.OPENROUTER_API_KEY
      : provider === 'ollama'
        ? env.OLLAMA_API_KEY
        : env.OMLX_API_KEY
  const envBaseURL =
    provider === 'openrouter'
      ? env.OPENROUTER_BASE_URL
      : provider === 'ollama'
        ? env.OLLAMA_BASE_URL
        : env.OMLX_BASE_URL
  const envModel =
    provider === 'openrouter'
      ? env.OPENROUTER_MODEL
      : provider === 'ollama'
        ? env.OLLAMA_MODEL
        : env.OMLX_MODEL

  return {
    provider,
    baseURL: overrides.baseURL ?? envBaseURL ?? defaults.baseURL,
    apiKey: overrides.apiKey !== undefined ? overrides.apiKey : (envKey ?? null),
    model: overrides.model ?? envModel ?? defaults.model,
  }
}

/** 调用 OpenAI 兼容的 chat completions 接口。 */
export async function chatWithProvider(
  target: ModelTarget,
  req: UnifiedChatRequest,
  deps: { fetchImpl?: typeof fetch } = {},
): Promise<UnifiedChatResponse> {
  const started = Date.now()
  const fetchImpl = deps.fetchImpl ?? fetch
  const timeoutMs = req.timeoutMs ?? TIMEOUT_MS

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json',
  }
  if (target.apiKey) headers.authorization = `Bearer ${target.apiKey}`
  if (target.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://tinyjs.app'
    headers['X-Title'] = 'Todo'
  }

  const body: Record<string, unknown> = {
    model: target.model,
    messages: req.messages,
    stream: false,
  }
  const params = req.params
  if (params?.temperature !== undefined) body.temperature = params.temperature
  if (params?.topP !== undefined) body.top_p = params.topP
  if (params?.maxTokens !== undefined) body.max_tokens = params.maxTokens
  if (params?.stop !== undefined) body.stop = params.stop

  try {
    const response = await fetchImpl(`${target.baseURL.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const raw = await response.text()
    const ms = Date.now() - started

    if (!response.ok) {
      return {
        ok: false,
        provider: target.provider,
        model: target.model,
        status: response.status,
        ms,
        text: '',
        error: raw.slice(0, 400),
        errorCode: mapStatus(response.status),
      }
    }

    let text = raw
    let usage: UnifiedChatResponse['usage']
    try {
      const parsed = JSON.parse(raw) as {
        choices?: {
          message?: {
            content?: string | null
            reasoning?: string | null
            reasoning_content?: string | null
          }
        }[]
        usage?: { prompt_tokens?: number; completion_tokens?: number }
      }
      const message = parsed.choices?.[0]?.message
      // 推理型模型（部分 OpenRouter/Ollama 模型）content 为空，把 reasoning 作为统一文本。
      text =
        message?.content?.trim() ||
        message?.reasoning?.trim() ||
        message?.reasoning_content?.trim() ||
        raw
      if (parsed.usage) {
        usage = {
          promptTokens: parsed.usage.prompt_tokens,
          completionTokens: parsed.usage.completion_tokens,
        }
      }
    } catch {
      // provider 返回非 JSON 时保留原始文本
    }

    const result: UnifiedChatResponse = {
      ok: true,
      provider: target.provider,
      model: target.model,
      status: response.status,
      ms,
      text: text.slice(0, TEXT_MAX_CHARS),
      error: '',
      errorCode: null,
    }
    if (usage) result.usage = usage
    return result
  } catch (error) {
    const ms = Date.now() - started
    const message = error instanceof Error ? error.message : String(error)
    const timedOut = /timeout|abort/i.test(message)
    return {
      ok: false,
      provider: target.provider,
      model: target.model,
      status: 0,
      ms,
      text: '',
      error: message,
      errorCode: timedOut ? 'TIMEOUT' : 'MODEL_CALL_FAILED',
    }
  }
}
