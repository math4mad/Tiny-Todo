/**
 * Layered .env loader for backend credentials (T3 MCP token, etc.).
 *
 * Order: repo `.env` (dev only) → app data `.env` → user config `.env` → `env`,
 * with the process environment filling gaps only.
 */
import { envFileCandidates, parseEnv } from './envFiles'

export { parseEnv }

export interface LoadedEnv {
  values: Record<string, string>
  sources: string[]
}

async function readIfPresent(path: string): Promise<string | null> {
  try {
    const bytes = await tjs.readFile(path)
    return new TextDecoder().decode(bytes)
  } catch {
    return null
  }
}

export async function detectProjectRoot(): Promise<string | null> {
  try {
    const cwd = typeof tjs === 'undefined' ? '' : tjs.cwd
    if (!cwd || cwd === '/') return null
    await tjs.stat(`${cwd}/tinyjs.json`)
    return cwd
  } catch {
    return null
  }
}

export async function loadEnv(dataDir: string, home: string): Promise<LoadedEnv> {
  const projectRoot = await detectProjectRoot()
  const values: Record<string, string> = {}
  const sources: string[] = []
  for (const candidate of envFileCandidates({ data: dataDir, home, projectRoot })) {
    const text = await readIfPresent(candidate.path)
    if (!text) continue
    for (const [key, value] of Object.entries(parseEnv(text))) values[key] = value
    sources.push(candidate.path)
  }
  try {
    for (const [key, value] of Object.entries(tjs.env as unknown as Record<string, string>)) {
      if (typeof value !== 'string' || key in values) continue
      values[key] = value
    }
  } catch {
    // no process env
  }
  return { values, sources }
}
