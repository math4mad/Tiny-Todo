// Stage 42 — the read-only code view.
//
// The workflow closes here: a card is handed to an executor, and the review
// happens in the app instead of a terminal. This is deliberately *read only* —
// editing stays with the agent — so the surface is a file tree and one file at
// a time, both bounded.
//
// Nothing here trusts the caller: the page passes a repo (kind + folder) and a
// *relative* path; every path is normalised, refused when it escapes the root
// (including through a symlink) and capped in size.

/** One row in the tree. `rel` is always forward-slashed and root-relative. */
export interface CodeEntry {
  rel: string
  /** last path segment, for display */
  name: string
  kind: 'dir' | 'file'
  /** bytes, files only */
  size?: number
  /** epoch ms, files only */
  mtime?: number
}

export interface CodeTree {
  ok: boolean
  error?: string
  /** the folder the tree was read from (absolute), for the header */
  root: string
  entries: CodeEntry[]
  /** more files existed than the cap allows */
  truncated: boolean
}

export interface CodeFile {
  ok: boolean
  error?: string
  rel: string
  /** UTF-8 text; empty for a binary file */
  text: string
  bytes: number
  /** the file was longer than the cap and was cut */
  truncated: boolean
  binary: boolean
  /** coarse highlighting hint from the extension (`ts`, `md`, …) */
  language: string
}

/** One side of a file at a commit; `null` means the file did not exist there. */
export interface CodeSide {
  text: string
  bytes: number
  binary: boolean
}

/**
 * A file as it was before and after one commit — what the review dialog renders
 * as a MergeView. Both sides are bounded exactly like `CodeFile`.
 */
export interface CodeDiff {
  ok: boolean
  error?: string
  rel: string
  hash: string
  /** before the commit; null for an added file (or a root commit) */
  before: CodeSide | null
  /** after the commit; null for a deleted file */
  after: CodeSide | null
  /** either side was cut at the cap */
  truncated: boolean
}

/** `a//b/./c` → `a/b/c`; `..` segments and absolute paths are refused. */
export function normalizeRepoPath(rel: string): string | null {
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
export function languageOfPath(rel: string): string {
  const name = rel.toLowerCase()
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''
  const map: Record<string, string> = {
    ts: 'ts', tsx: 'tsx', js: 'js', jsx: 'jsx', mjs: 'js', cjs: 'js',
    json: 'json', md: 'md', css: 'css', html: 'html',
    yml: 'yaml', yaml: 'yaml', toml: 'toml',
    sh: 'bash', bash: 'bash', zsh: 'bash',
    py: 'python', rs: 'rust', go: 'go', sql: 'sql', swift: 'swift',
    c: 'c', h: 'c', cpp: 'cpp', java: 'java', rb: 'ruby', lock: 'text',
  }
  if (map[ext]) return map[ext]
  if (name.endsWith('dockerfile') || name === 'makefile') return 'text'
  return ext && ext.length <= 4 ? ext : 'text'
}

/** What the directories list skips by default. */
export const CODE_IGNORED_DIRS = [
  '.git',
  'node_modules',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  'dist',
  'build',
  'coverage',
  '.venv',
  'venv',
  '__pycache__',
  '.idea',
  '.DS_Store',
] as const

export const CODE_MAX_ENTRIES = 4000
export const CODE_MAX_BYTES = 400_000
/** Deeper than this is a symlink loop or a vendored tree, not a project. */
export const CODE_MAX_DEPTH = 12
