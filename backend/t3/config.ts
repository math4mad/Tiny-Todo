/**
 * P1-1 — T3 Code MCP configuration.
 *
 * Endpoint and token are never hard-coded:
 *   1. `T3_MCP_URL` / `T3_MCP_BEARER_TOKEN` come from the same env layers as
 *      provider keys (process env / app data `.env` / user config `.env`);
 *   2. when the URL is absent we read T3's own
 *      `~/.t3/userdata/server-runtime.json` and append `/mcp`.
 *
 * The token has no runtime-file fallback; it must be configured explicitly.
 */
import type { T3ErrorCode } from './types'

export const T3_MCP_URL_ENV = 'T3_MCP_URL'
export const T3_MCP_TOKEN_ENV = 'T3_MCP_BEARER_TOKEN'
export const T3_MCP_RUNTIME_ENV = 'T3_MCP_RUNTIME_FILE'

export const T3_DEFAULT_RUNTIME_PATH = '.t3/userdata/server-runtime.json'

export interface T3McpConfig {
  endpoint: string
  token: string
  endpointSource: 'env' | 'runtime'
}

export type T3McpConfigResult =
  | { ok: true; config: T3McpConfig }
  | { ok: false; code: Extract<T3ErrorCode, 'auth' | 'unreachable'>; message: string }

export interface T3McpConfigInput {
  /** Values loaded from process env / `.env` files. */
  env: Record<string, string | undefined>
  /** Contents of `~/.t3/userdata/server-runtime.json`, when readable. */
  runtimeText?: string | null
  runtimePath?: string
}

function clean(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

/** Build the MCP endpoint from T3's runtime descriptor (`origin` or host:port). */
export function endpointFromRuntime(runtimeText: string | null | undefined): string | null {
  const text = clean(runtimeText)
  if (!text) return null
  try {
    const runtime = JSON.parse(text) as Record<string, unknown>
    const origin = clean(runtime.origin)
    if (origin) return `${origin.replace(/\/+$/, '')}/mcp`
    const host = clean(runtime.host)
    const port = typeof runtime.port === 'number' ? runtime.port : Number(clean(runtime.port))
    if (host && Number.isFinite(port) && port > 0) {
      return `http://${host}:${port}/mcp`
    }
  } catch {
    // A corrupt runtime descriptor is treated as unavailable.
  }
  return null
}

export function resolveT3McpConfig(input: T3McpConfigInput): T3McpConfigResult {
  const envUrl = clean(input.env[T3_MCP_URL_ENV])
  const runtimeUrl = envUrl ? null : endpointFromRuntime(input.runtimeText)
  const endpoint = envUrl ?? runtimeUrl
  if (!endpoint) {
    const runtimePath = input.runtimePath ?? `~/${T3_DEFAULT_RUNTIME_PATH}`
    return {
      ok: false,
      code: 'unreachable',
      message:
        `T3 MCP endpoint is not configured. Set ${T3_MCP_URL_ENV} or start T3 Code (${runtimePath}).`,
    }
  }
  const token = clean(input.env[T3_MCP_TOKEN_ENV])
  if (!token) {
    return {
      ok: false,
      code: 'auth',
      message: `T3 MCP token is not configured. Set ${T3_MCP_TOKEN_ENV}.`,
    }
  }
  return {
    ok: true,
    config: {
      endpoint,
      token,
      endpointSource: envUrl ? 'env' : 'runtime',
    },
  }
}

/** Runtime descriptor location under a user's home directory. */
export function runtimePathForHome(home: string, env?: Record<string, string | undefined>): string {
  const override = clean(env?.[T3_MCP_RUNTIME_ENV])
  if (override) return override
  return `${home.replace(/\/+$/, '')}/${T3_DEFAULT_RUNTIME_PATH}`
}
