// Stage 42 — read a project's folder for the code view.
//
// Read-only by design: the app shows what an agent changed, it does not edit.
// Two rules carry the weight:
//
//   1. the caller never passes an absolute path — only a repo (kind + folder)
//      plus a root-relative path, and every path is resolved and re-checked
//      against the real root, so `../..` and a symlink out of the folder both
//      fail;
//   2. everything is bounded — a file tree with a cap, one file with a byte
//      cap — so pointing a project at a huge repository cannot freeze the page.
import {
  CODE_IGNORED_DIRS,
  CODE_MAX_BYTES,
  CODE_MAX_ENTRIES,
  type CodeEntry,
  type CodeFile,
  type CodeTree,
} from '../src/shared/code'
import type { RepoRef } from '../src/shared/types'

const decoder = new TextDecoder()

function expandHome(target: string, home: string): string {
  if (target === '~') return home
  if (target.startsWith('~/')) return `${home}/${target.slice(2)}`
  return target
}

/** `a//b/./c` → `a/b/c`; `..` segments are rejected rather than resolved. */
export function normalizeRel(rel: string): string | null {
  const raw = rel.replace(/\\/g, '/').trim()
  if (!raw) return ''
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) return null
  const parts: string[] = []
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') return null
    parts.push(part)
  }
  return parts.join('/')
}

/** Coarse language tag for highlighting; the viewer only needs a hint. */
export function languageOf(rel: string): string {
  const name = rel.toLowerCase()
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''
  const map: Record<string, string> = {
    ts: 'ts',
    tsx: 'tsx',
    js: 'js',
    jsx: 'jsx',
    mjs: 'js',
    cjs: 'js',
    json: 'json',
    md: 'md',
    css: 'css',
    html: 'html',
    yml: 'yaml',
    yaml: 'yaml',
    toml: 'toml',
    sh: 'bash',
    bash: 'bash',
    zsh: 'bash',
    py: 'python',
    rs: 'rust',
    go: 'go',
    sql: 'sql',
    swift: 'swift',
    c: 'c',
    h: 'c',
    cpp: 'cpp',
    java: 'java',
    rb: 'ruby',
    lock: 'text',
  }
  if (map[ext]) return map[ext]
  if (name.endsWith('dockerfile') || name === 'makefile') return 'text'
  return ext && ext.length <= 4 ? ext : 'text'
}

async function isDir(path: string): Promise<boolean> {
  try {
    return (await tjs.stat(path)).isDirectory
  } catch {
    return false
  }
}

/** The folder a local repo points at, or null with the reason. */
async function resolveRoot(repo: RepoRef, home: string): Promise<{ root: string } | { error: string }> {
  const target = repo.target.trim()
  if (!target) return { error: 'No repository configured' }
  if (repo.kind === 'remote') {
    return { error: 'The code view reads a local folder; this project uses a remote repo.' }
  }
  const root = expandHome(target, home).replace(/\/+$/, '')
  if (!(await isDir(root))) return { error: `Folder not found: ${root}` }
  return { root }
}

/**
 * The resolved absolute path of `rel` inside `root`, or null when it escapes.
 *
 * The lexical check catches `..` (already refused by `normalizeRel`); the
 * `realpath` check catches a symlink pointing outside the folder, which is the
 * case a string check cannot see.
 */
async function safeJoin(root: string, rel: string): Promise<string | null> {
  const clean = normalizeRel(rel)
  if (clean === null) return null
  const full = clean ? `${root}/${clean}` : root
  try {
    const real = typeof tjs.realPath === 'function' ? await tjs.realPath(full) : full
    const base = typeof tjs.realPath === 'function' ? await tjs.realPath(root) : root
    if (real !== base && !real.startsWith(`${base}/`)) return null
    return full
  } catch {
    return null
  }
}

/** One directory listing, sorted the way a file tree is read: dirs first. */
async function listDir(path: string): Promise<{ name: string; kind: 'dir' | 'file' }[]> {
  const rows: { name: string; kind: 'dir' | 'file' }[] = []
  try {
    for await (const entry of await tjs.readDir(path)) {
      const name = String(entry.name ?? '')
      if (!name || name === '.DS_Store') continue
      const kind = entry.isDirectory ? 'dir' : 'file'
      if (kind === 'dir' && (CODE_IGNORED_DIRS as readonly string[]).includes(name)) continue
      rows.push({ name, kind })
    }
  } catch {
    return []
  }
  rows.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1))
  return rows
}

/**
 * Walk the folder breadth-first, up to `CODE_MAX_ENTRIES` rows.
 *
 * Bounded breadth-first rather than a full recursive walk: the root's own files
 * are visible even in a repository with a million of them.
 */
export async function listRepoFiles(repo: RepoRef, home: string): Promise<CodeTree> {
  const resolved = await resolveRoot(repo, home)
  if ('error' in resolved) return { ok: false, error: resolved.error, root: '', entries: [], truncated: false }
  const { root } = resolved

  const entries: CodeEntry[] = []
  const queue: string[] = ['']
  let truncated = false
  while (queue.length > 0) {
    const dir = queue.shift() as string
    const rows = await listDir(dir ? `${root}/${dir}` : root)
    for (const row of rows) {
      if (entries.length >= CODE_MAX_ENTRIES) {
        truncated = true
        break
      }
      const rel = dir ? `${dir}/${row.name}` : row.name
      const entry: CodeEntry = { rel, name: row.name, kind: row.kind }
      if (row.kind === 'file') {
        try {
          const stat = await tjs.stat(`${root}/${rel}`)
          entry.size = Number(stat.size) || 0
          entry.mtime = stat.mtim instanceof Date ? stat.mtim.getTime() : Number(stat.mtim) || 0
        } catch {
          // unreadable file: still listed
        }
      } else {
        queue.push(rel)
      }
      entries.push(entry)
    }
    if (truncated) break
  }
  return { ok: true, root, entries, truncated }
}

/** Read one file as text, cut at the cap; a NUL in the head means binary. */
export async function readRepoFile(
  repo: RepoRef,
  rel: string,
  home: string,
): Promise<CodeFile> {
  const empty: CodeFile = {
    ok: false,
    rel,
    text: '',
    bytes: 0,
    truncated: false,
    binary: false,
    language: languageOf(rel),
  }
  const resolved = await resolveRoot(repo, home)
  if ('error' in resolved) return { ...empty, error: resolved.error }
  const clean = normalizeRel(rel)
  if (clean === null) return { ...empty, error: 'Path is outside the project folder' }
  if (!clean) return { ...empty, error: 'A file path is required' }
  const full = await safeJoin(resolved.root, clean)
  if (!full) return { ...empty, error: 'Path is outside the project folder' }
  if (await isDir(full)) return { ...empty, error: 'That is a folder' }

  try {
    const stat = await tjs.stat(full)
    const bytes = await tjs.readFile(full)
    const head = bytes.subarray(0, 8192)
    const binary = head.includes(0)
    const size = Number(stat.size) || bytes.byteLength
    const truncated = bytes.byteLength > CODE_MAX_BYTES
    return {
      ok: true,
      rel: clean,
      text: binary ? '' : decoder.decode(truncated ? bytes.subarray(0, CODE_MAX_BYTES) : bytes),
      bytes: size,
      truncated,
      binary,
      language: languageOf(clean),
    }
  } catch (error) {
    return { ...empty, error: error instanceof Error ? error.message : String(error) }
  }
}
