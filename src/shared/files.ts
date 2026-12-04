/**
 * Stage 11 — folder tree payloads shared by the page and the backend.
 *
 * The page never touches the filesystem: it asks the backend for one bounded
 * slice of a project's folder (`fs:tree`) and gets back plain JSON, so the tree
 * also survives a browser-only `npm run dev` (where the call fails with a
 * readable message instead of a stack trace).
 */
import type { RepoKind } from './types'

export type FileKind = 'file' | 'dir'

/** One entry in a project's folder tree. */
export interface FileNode {
  name: string
  /** absolute path, used as a stable React key and for reveal */
  path: string
  kind: FileKind
  /** present on directories; omitted (or empty) once the depth/entry cap is hit */
  children?: FileNode[]
}

/** Result of `fs:tree` — `ok: false` carries a message for the UI to show. */
export interface FileTreeResult {
  ok: boolean
  error?: string
  kind: RepoKind
  target: string
  /** resolved directory actually read */
  path?: string
  root?: FileNode
  /** true when the walk stopped early because it hit a cap */
  truncated?: boolean
  /** entries visited before the cap, for the "…" footer */
  count?: number
}

/** Depth / size ceilings — enough to read a project's shape, cheap to send. */
export const MAX_TREE_DEPTH = 8
export const MAX_TREE_ENTRIES = 4000

/** Folders never worth walking into for a source-project overview. */
export const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '.build',
  '.next',
  '.turbo',
  'dist',
  'build',
  'target',
  'out',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
  '.DS_Store',
])

export function emptyTree(repo: { kind: RepoKind; target: string }, error: string): FileTreeResult {
  return { ok: false, error, kind: repo.kind, target: repo.target }
}

/** Ids of every directory in a tree — used to fully expand `src`. */
export function collectDirIds(node: FileNode | undefined, acc: string[] = []): string[] {
  if (!node || node.kind !== 'dir') return acc
  acc.push(node.path)
  for (const child of node.children ?? []) collectDirIds(child, acc)
  return acc
}