/**
 * Stage 58 — where provider keys come from, and how they are written back.
 *
 * A packaged app is launched with its working directory at `/` (macOS), so the
 * repository `.env` that works under `tinyjs dev` is simply not there. Keys now
 * come from three layers:
 *
 *   Keychain (saved in the app)  →  app data `.env`  →  user config files
 *
 * This module owns the file half: the candidate list per launch mode, the
 * parser, and the line edits used when the UI saves a key to disk. It is pure
 * — no `tjs` access — so the precedence rules are unit-testable.
 */

/** Which launch mode a file belongs to; the UI groups the list by this. */
export type EnvFileKind = 'project' | 'data' | 'config'

export interface EnvFileCandidate {
  path: string
  kind: EnvFileKind
  /** the app may write here (data dir and user config, never the repo) */
  writable: boolean
}

export interface EnvFileInput {
  /** `(await app.paths()).data` */
  data: string
  /** `(await app.paths()).home` */
  home: string
  /**
   * `tjs.cwd` when it looks like the project root (contains `tinyjs.json`).
   * Null in a packaged app, where the cwd is not the repo.
   */
  projectRoot: string | null
}

/**
 * Files to read, least specific first — later entries win, so a user-level
 * file overrides the per-app one, which overrides the repo during development.
 */
export function envFileCandidates(input: EnvFileInput): EnvFileCandidate[] {
  const list: EnvFileCandidate[] = []
  if (input.projectRoot) {
    list.push({ path: `${input.projectRoot}/.env`, kind: 'project', writable: false })
  }
  list.push({ path: `${input.data}/.env`, kind: 'data', writable: true })
  list.push({ path: `${input.home}/.config/todo/.env`, kind: 'config', writable: true })
  list.push({ path: `${input.home}/.config/todo/env`, kind: 'config', writable: true })
  return list
}

/** `OPENCODER_API_kEY` vs `OPENCODE_API_KEY` — compare without punctuation. */
export function canonical(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function isEnvName(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
}

/** Minimal .env reader: `KEY=value`, `#` comments, optional quotes. */
export function parseEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const at = line.indexOf('=')
    if (at <= 0) continue
    const key = line.slice(0, at).trim().replace(/^export\s+/, '')
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    let value = line.slice(at + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    env[key] = value
  }
  return env
}

/** The variable name on one line, or null for a blank / comment / junk line. */
function lineKey(line: string): string | null {
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith('#')) return null
  const at = trimmed.indexOf('=')
  if (at <= 0) return null
  const key = trimmed.slice(0, at).trim().replace(/^export\s+/, '')
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : null
}

/** Values that would confuse a shell or the parser get double quotes. */
function formatValue(value: string): string {
  if (/^[A-Za-z0-9_\-.:/@+]+$/.test(value)) return value
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function lines(text: string): string[] {
  if (!text) return []
  return text.replace(/\r\n/g, '\n').split('\n')
}

function join(linesOut: string[]): string {
  // Drop trailing blanks, then end the file with exactly one newline.
  while (linesOut.length > 0 && linesOut[linesOut.length - 1] === '') linesOut.pop()
  return `${linesOut.join('\n')}\n`
}

/** Set `KEY=value`, keeping comments and order; duplicates collapse to one. */
export function upsertEnvVar(text: string, key: string, value: string): string {
  const rendered = `${key}=${formatValue(value)}`
  const out: string[] = []
  let written = false
  for (const line of lines(text)) {
    if (lineKey(line) !== key) {
      out.push(line)
      continue
    }
    if (!written) {
      out.push(rendered)
      written = true
    }
    // a duplicate of the same key is dropped
  }
  if (!written) {
    while (out.length > 0 && out[out.length - 1].trim() === '') out.pop()
    out.push(rendered)
  }
  return join(out)
}

/** Remove every line that sets `key`; the rest of the file is untouched. */
export function removeEnvVar(text: string, key: string): string {
  const out = lines(text).filter((line) => lineKey(line) !== key)
  return join(out)
}
