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
