// Stage 84 — M8c per-run worktree workspace and rollback.
//
// Autopilot runs no longer edit the project's main working tree: each run gets
// a fresh linked worktree + branch at the main tree's HEAD. On finish the
// backend auto-commits leftover changes only on success (inside the run branch),
// keeps the worktree when it has unmerged changes, and cleans up only a clean
// worktree with no changes. Nothing here merges or pushes.
import type { RepoRef, RunWorkspace } from '../src/shared/types'
import type { RunWorkspaceRollbackResult } from '../src/shared/runManifest'
import type { RepoSnapshot } from '../src/shared/runManifest'
import { captureRepoSnapshot } from './runManifest'
import { gitWorktreeCreate, gitWorktreeRemove, gitWorktrees } from './git'

interface ActiveWorkspace {
  runId: string
  mainCwd: string
  path: string
  branch: string | null
  baseSha: string | null
  baseBranch: string | null
  mainDirtyBefore: boolean | null
  label: string
  isolated: boolean
  home: string
}

const active = new Map<string, ActiveWorkspace>()

/** Test hook: forget in-memory workspaces between cases. */
export function resetRunWorkspaces(): void {
  active.clear()
}

interface CmdResult {
  code: number
  out: string
  err: string
}

async function runGit(args: string[], cwd?: string): Promise<CmdResult> {
  try {
    const proc = tjs.spawn(['git', ...args], {
      ...(cwd ? { cwd } : {}),
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [out, err, status] = await Promise.all([
      proc.stdout ? proc.stdout.text() : Promise.resolve(''),
      proc.stderr ? proc.stderr.text() : Promise.resolve(''),
      proc.wait(),
    ])
    return { code: status.exit_status, out, err }
  } catch (error) {
    return { code: 1, out: '', err: error instanceof Error ? error.message : String(error) }
  }
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0]?.trim() ?? ''
}

function cleanCwd(value: string): string {
  return String(value ?? '').trim().replace(/\/+$/, '') || '/'
}

function samePath(a: string, b: string): boolean {
  return cleanCwd(a) === cleanCwd(b)
}

function sharedWorkspace(mainCwd: string, branch: string | null): RunWorkspace {
  return {
    mode: 'shared',
    path: mainCwd,
    branch,
    mainCwd,
    baseSha: null,
    baseBranch: branch,
    mainDirtyBefore: null,
    cleanup: 'shared',
    autoCommitted: false,
    rolledBackAt: null,
  }
}

/**
 * Create (or recognize a non-git fallback for) the workspace of one run.
 * Non-git folders fall back to a shared workspace so autopilot keeps working;
 * git repos always get an isolated linked worktree at the main tree's HEAD.
 */
export async function createRunWorkspace(
  runId: string,
  mainCwdRaw: string,
  home: string,
  options: { label?: string } = {},
): Promise<{ ok: true; workspace: RunWorkspace } | { ok: false; error: string }> {
  const mainCwd = cleanCwd(mainCwdRaw)
  const probe = await runGit(['rev-parse', '--show-toplevel'], mainCwd)
  if (probe.code !== 0) {
    const workspace = sharedWorkspace(mainCwd, null)
    active.set(runId, {
      runId,
      mainCwd,
      path: mainCwd,
      branch: null,
      baseSha: null,
      baseBranch: null,
      mainDirtyBefore: null,
      label: String(options.label ?? '').trim(),
      isolated: false,
      home,
    })
    return { ok: true, workspace }
  }

  const mainRoot = cleanCwd(firstLine(probe.out)) || mainCwd
  const shaRes = await runGit(['rev-parse', 'HEAD'], mainRoot)
  const baseSha = shaRes.code === 0 ? firstLine(shaRes.out) || null : null
  const branchRes = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], mainRoot)
  const rawBranch = branchRes.code === 0 ? firstLine(branchRes.out) : ''
  const baseBranch = rawBranch && rawBranch !== 'HEAD' ? rawBranch : null
  const statusRes = await runGit(['status', '--porcelain'], mainRoot)
  const mainDirtyBefore = statusRes.code === 0 ? statusRes.out.trim().length > 0 : null

  const safe = runId.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'run'
  const branch = `agent/run-${safe}`
  const short = safe.slice(-24)
  const path = `${mainRoot}-run-${short}`
  const created = await gitWorktreeCreate(
    { kind: 'local', target: mainRoot },
    { branch, path },
    home,
  )
  if (!created.ok) {
    return { ok: false, error: created.error ?? 'Could not create run worktree' }
  }

  const workspace: RunWorkspace = {
    mode: 'worktree',
    path,
    branch,
    mainCwd: mainRoot,
    baseSha,
    baseBranch,
    mainDirtyBefore,
    cleanup: 'active',
    autoCommitted: false,
    rolledBackAt: null,
  }
  active.set(runId, {
    runId,
    mainCwd: mainRoot,
    path,
    branch,
    baseSha,
    baseBranch,
    mainDirtyBefore,
    label: String(options.label ?? '').trim(),
    isolated: true,
    home,
  })
  return { ok: true, workspace }
}

/**
 * Freeze the workspace state at run finish: on success commit leftover changes
 * on the run branch; decide whether the worktree can be cleaned up (only when
 * it has no commits and no uncommitted changes) or must be kept for review.
 */
export async function prepareRunWorkspace(
  runId: string,
  options: { ok: boolean },
): Promise<{ workspace?: RunWorkspace; end?: RepoSnapshot | null; cleanup: boolean }> {
  const record = active.get(runId)
  if (!record) return { cleanup: false }
  if (!record.isolated) {
    return {
      workspace: sharedWorkspace(record.mainCwd, record.baseBranch),
      cleanup: false,
    }
  }

  const before = await captureRepoSnapshot(record.path, record.baseSha).catch(() => null)
  let autoCommitted = false
  if (options.ok && before?.dirty === true) {
    const staged = await runGit(['add', '-A'], record.path)
    if (staged.code === 0) {
      const message = `autopilot: ${record.label || record.branch || record.runId}`
        .replace(/\s+/g, ' ')
        .slice(0, 120)
      const committed = await runGit(
        [
          '-c',
          'user.name=Tiny-Todo',
          '-c',
          'user.email=tiny-todo@local',
          '-c',
          'commit.gpgsign=false',
          'commit',
          '-m',
          message,
        ],
        record.path,
      )
      autoCommitted = committed.code === 0
    }
  }

  const end = await captureRepoSnapshot(record.path, record.baseSha).catch(() => null)
  const effectiveEnd = end ?? before
  const changed = Boolean(
    effectiveEnd &&
      (effectiveEnd.sha !== record.baseSha ||
        effectiveEnd.dirty === true ||
        (autoCommitted && record.baseSha !== null)),
  )
  const cleanup = !changed
  const workspace: RunWorkspace = {
    mode: 'worktree',
    path: record.path,
    branch: record.branch,
    mainCwd: record.mainCwd,
    baseSha: record.baseSha,
    baseBranch: record.baseBranch,
    mainDirtyBefore: record.mainDirtyBefore,
    cleanup: cleanup ? 'cleaned' : 'kept',
    autoCommitted,
    rolledBackAt: null,
  }
  return { workspace, end: effectiveEnd, cleanup }
}

/** Remove a clean run worktree and its run branch (safe only after no changes). */
export async function cleanupRunWorkspace(
  runId: string,
): Promise<{ ok: boolean; error?: string }> {
  const record = active.get(runId)
  if (!record) return { ok: true }
  active.delete(runId)
  if (!record.isolated) return { ok: true }
  const removed = await gitWorktreeRemove(
    { kind: 'local', target: record.mainCwd },
    { path: record.path },
    record.home,
  )
  if (!removed.ok) return { ok: false, error: removed.error ?? 'Could not clean up run worktree' }
  if (record.branch) {
    // Only safe -d: a merged/empty branch goes; anything else stays for review.
    await runGit(['branch', '-d', record.branch], record.mainCwd)
  }
  return { ok: true }
}

/** Drop the in-memory record without touching the kept worktree. */
export function forgetRunWorkspace(runId: string): void {
  active.delete(runId)
}

/** Stop/throw cleanup for a workspace whose run never started (always empty). */
export async function cancelRunWorkspace(runId: string): Promise<void> {
  await cleanupRunWorkspace(runId).catch(() => undefined)
}

/**
 * Explicit, user-confirmed rollback of a failed run workspace: reset the run
 * branch/worktree to the pre-run base commit, drop untracked files, remove the
 * worktree and delete the run branch. The main working tree is untouched.
 */
export async function rollbackRunWorkspace(
  input: { mainCwd?: string; path?: string; branch?: string | null; baseSha?: string | null },
  home = '',
): Promise<RunWorkspaceRollbackResult> {
  const mainCwd = cleanCwd(String(input?.mainCwd ?? ''))
  const path = cleanCwd(String(input?.path ?? ''))
  if (!mainCwd || !path || mainCwd === '/') return { ok: false, error: 'Workspace path is required' }
  const repo: RepoRef = { kind: 'local', target: mainCwd }
  const listed = await gitWorktrees(repo, home)
  if (!listed.ok) return { ok: false, error: listed.error ?? 'Could not read worktrees' }
  const tree = listed.worktrees.find((item) => samePath(item.path, path))
  if (!tree) return { ok: false, error: 'Run worktree no longer exists' }
  if (tree.isMain) return { ok: false, error: 'The main worktree cannot be rolled back' }

  const baseSha = String(input.baseSha ?? '').trim()
  if (baseSha) {
    const reset = await runGit(['reset', '--hard', baseSha], tree.path)
    if (reset.code !== 0) {
      return { ok: false, error: firstLine(reset.err) || 'git reset failed' }
    }
  }
  const clean = await runGit(['clean', '-fd'], tree.path)
  if (clean.code !== 0) {
    return { ok: false, error: firstLine(clean.err) || 'git clean failed' }
  }
  const removed = await gitWorktreeRemove(repo, { path: tree.path }, home)
  if (!removed.ok) return { ok: false, error: removed.error ?? 'Could not remove run worktree' }
  const branch = String(input.branch ?? tree.branch ?? '').trim()
  if (branch) await runGit(['branch', '-d', branch], mainCwd)
  for (const [runId, record] of active) {
    if (samePath(record.path, tree.path)) active.delete(runId)
  }
  return { ok: true, rolledBackAt: new Date().toISOString() }
}
