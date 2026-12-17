/**
 * P1-1 — production config loader for the T3 Code read-only service.
 *
 * Values come from the same layered env as provider keys (`loadEnv`), plus
 * T3's runtime descriptor for the default endpoint. Nothing is hard-coded.
 */
import { loadEnv } from '../agents'
import { runtimePathForHome, resolveT3McpConfig, type T3McpConfigResult } from './config'
import { createT3ReadService, type T3ReadService, type T3ReadServiceOptions } from './service'

function processEnv(): Record<string, string> {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(proc?.env ?? {})) {
    if (typeof value === 'string') out[key] = value
  }
  return out
}

export async function loadT3McpConfigForApp(app?: TinyApp): Promise<T3McpConfigResult> {
  let values: Record<string, string> = {}
  let home = ''
  if (typeof tjs !== 'undefined' && app) {
    try {
      const paths = await app.paths()
      home = paths.home
      values = (await loadEnv(paths.data, paths.home, app)).values
    } catch {
      values = processEnv()
    }
  } else {
    values = processEnv()
  }
  const runtimePath = runtimePathForHome(home, values)
  let runtimeText: string | null = null
  if (typeof tjs !== 'undefined' && home) {
    try {
      runtimeText = new TextDecoder().decode(await tjs.readFile(runtimePath))
    } catch {
      runtimeText = null
    }
  }
  if (!values.T3_MCP_BEARER_TOKEN) {
    values = { ...processEnv(), ...values }
  }
  return resolveT3McpConfig({ env: values, runtimeText, runtimePath })
}

export function createT3ReadServiceForApp(
  app?: TinyApp,
  options: Omit<T3ReadServiceOptions, 'config'> = {},
): T3ReadService {
  return createT3ReadService({
    ...options,
    config: () => loadT3McpConfigForApp(app),
  })
}
