/**
 * Stage 7 — git tree payloads shared by the page and the backend.
 *
 * The page never touches git: it asks the backend for one bounded slice of
 * history (`MAX_COMMITS`) and gets back plain JSON, so the graph is drawn from
 * data that also survives a browser-only `npm run dev` (where the call fails
 * with a readable message instead of a stack trace).
 */
import type { RepoKind, RepoRef } from './types'

export type CommitRefKind = 'head' | 'branch' | 'remote' | 'tag'

/** One decoration on a commit, e.g. `main`, `origin/main`, `v1.2.0`. */
export interface CommitRef {
  name: string
  kind: CommitRefKind
}

export interface GitCommit {
  hash: string
  parents: string[]
  author: string
  email: string
  /** unix seconds */
  time: number
  subject: string
  refs: CommitRef[]
}

/** Result of `git:graph` — `ok: false` carries a message for the UI to show. */
export interface GitGraph {
  ok: boolean
  error?: string
  kind: RepoKind
  target: string
  /** resolved repo directory git actually read */
  path?: string
  /** current branch, or null for a detached HEAD */
  branch?: string | null
  commits: GitCommit[]
  /** true when the backend fetched / cloned on this call */
  synced?: boolean
  fetchedAt?: string
}

/**
 * Stage 37 — one working tree of a repository (read-only).
 *
 * A linked worktree has a `.git` *file* pointing into the main tree's
 * `worktrees/<name>/`; it shares objects and refs but has its own HEAD, so it is
 * usually checked out on a different branch. Copying a project folder to another
 * machine does not copy its siblings — they are local state, like the graph.
 */
export interface GitWorktree {
  path: string
  /** commit the tree is checked out at */
  head: string | null
  /** branch name (no `refs/heads/`), null when detached or bare */
  branch: string | null
  isMain: boolean
  bare: boolean
  detached: boolean
  /** reason string when the tree is locked */
  locked: string | null
  /** the folder is gone; `git worktree prune` would clear the metadata */
  prunable: boolean
  /** uncommitted changes (only checked for trees that exist) */
  dirty: boolean
}

export interface GitWorktrees {
  ok: boolean
  error?: string
  /** the main working tree's folder */
  path?: string
  worktrees: GitWorktree[]
  readAt: string
}

/** Structured failure codes for worktree create / remove / prune (Stage 83). */
export type WorktreeErrorCode =
  | 'remote'
  | 'not_found'
  | 'branch_checked_out'
  | 'branch_invalid'
  | 'path_exists'
  | 'dirty'
  | 'is_main'
  | 'locked'
  | 'prunable'
  | 'git_failed'

/** Result of a worktree mutation, with the refreshed list on success. */
export interface GitWorktreeResult {
  ok: boolean
  code?: WorktreeErrorCode
  error?: string
  /** the created worktree folder (create only) */
  worktreePath?: string
  /** the branch the created worktree is checked out on (create only) */
  branch?: string
  /** the main working tree's folder */
  path?: string
  worktrees: GitWorktree[]
  readAt: string
}

/** History window per request — enough to read a project's shape, cheap to send. */
export const MAX_COMMITS = 250

/** One file of a commit's diff, as `git show` reports it. */
export interface GitCommitFile {
  path: string
  /** `git --name-status` letter: A / M / D / R (renames keep the old path) */
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'unknown'
  additions: number
  deletions: number
  /** binary files report `-` instead of line counts */
  binary?: boolean
}

/**
 * Result of `git:commit` — one commit in full for the right-hand pane: the
 * graph only carries what a row needs, so the body and the diff are fetched
 * when a commit is actually opened.
 */
export interface GitCommitDetail {
  ok: boolean
  error?: string
  commit?: GitCommit
  /** commit message body without the subject line */
  body?: string
  files: GitCommitFile[]
  additions: number
  deletions: number
}

export function emptyGraph(repo: RepoRef, error: string): GitGraph {
  return { ok: false, error, kind: repo.kind, target: repo.target, commits: [] }
}

/** `~/Projects/x` for local repos, `github.com/a/b` for remote ones. */
export function repoLabel(repo: RepoRef): string {
  if (repo.kind === 'local') return repo.target.replace(/\/+$/, '')
  return repo.target
    .replace(/^[a-z+]+:\/\//i, '')
    .replace(/^git@([^:]+):/i, '$1/')
    .replace(/\.git$/i, '')
    .replace(/^.*@/, '')
}

/** Short, stable identity for a remote URL — used for the clone cache folder. */
export function repoSyncKey(repo: RepoRef): string {
  const source = `${repo.kind}:${repo.target}`
  let hash = 2166136261
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  const slug = repoTargetSlug(repo.target)
  return `${slug}-${(hash >>> 0).toString(36)}`
}

function repoTargetSlug(target: string): string {
  const tail = target
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .split(/[/:]/)
    .filter(Boolean)
    .pop()
  return (tail ?? 'repo').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 40) || 'repo'
}
