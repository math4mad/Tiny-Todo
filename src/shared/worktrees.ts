/**
 * Stage 83 — pure worktree parsing and error mapping shared by the backend,
 * the UI and the tests. Nothing here spawns git or touches the filesystem.
 */
import type { GitWorktree, WorktreeErrorCode } from './git'

/**
 * Parse `git worktree list --porcelain`.
 *
 * One block per tree, separated by a blank line:
 *   worktree <path> / HEAD <sha> / branch refs/heads/<name> | detached
 *   [bare] [locked [reason]] [prunable [reason]]
 * The first block is the main tree. Dirty state costs one `status` per tree
 * and is filled in by the backend.
 */
export function parseWorktreeList(stdout: string): GitWorktree[] {
  const trees: GitWorktree[] = []
  for (const block of stdout.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    if (lines.length === 0) continue
    const tree: GitWorktree = {
      path: '',
      head: null,
      branch: null,
      isMain: trees.length === 0,
      bare: false,
      detached: false,
      locked: null,
      prunable: false,
      dirty: false,
    }
    for (const line of lines) {
      if (line.startsWith('worktree ')) tree.path = line.slice('worktree '.length).trim()
      else if (line.startsWith('HEAD ')) tree.head = line.slice('HEAD '.length).trim() || null
      else if (line.startsWith('branch ')) {
        tree.branch = line.slice('branch '.length).replace('refs/heads/', '').trim()
      } else if (line === 'bare') tree.bare = true
      else if (line === 'detached') tree.detached = true
      else if (line.startsWith('locked')) {
        tree.locked = line.slice('locked'.length).trim() || 'locked'
      } else if (line.startsWith('prunable')) tree.prunable = true
    }
    if (tree.path) trees.push(tree)
  }
  return trees
}

/** Map git's stderr to a structured worktree error code. */
export function classifyWorktreeGitError(stderr: string): WorktreeErrorCode {
  const text = String(stderr ?? '')
  if (/already checked out at|is already checked out/i.test(text)) return 'branch_checked_out'
  if (/invalid branch name|not a valid branch name|not a valid ref/i.test(text)) return 'branch_invalid'
  if (/already exists/i.test(text)) return 'path_exists'
  if (/contains modified or untracked files|use --force to delete|working tree is dirty/i.test(text)) {
    return 'dirty'
  }
  if (/cannot remove a locked working tree|cannot remove a locked|is locked/i.test(text)) return 'locked'
  if (/cannot remove .*main working tree|is the main working tree/i.test(text)) return 'is_main'
  if (/is not a working tree|not a working tree|not a git repository/i.test(text)) return 'not_found'
  return 'git_failed'
}

/** Last path segment, for telling same-named branches / detached trees apart in chips. */
export function worktreePathTail(path: string): string {
  const parts = String(path ?? '').replace(/\/+$/, '').split('/').filter(Boolean)
  return parts[parts.length - 1] ?? path
}
