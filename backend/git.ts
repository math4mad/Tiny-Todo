// Stage 7 — read a project's git history for the graph view.
//
// `git` runs as a subprocess with an argv array (never a shell), so a repo path
// or URL taken from the page can only ever be an argument, not a command.
import {
  MAX_COMMITS,
  repoSyncKey,
  type CommitRef,
  type GitCommit,
  type GitCommitDetail,
  type GitCommitFile,
  type GitGraph,
  type GitWorktree,
  type GitWorktreeResult,
  type WorktreeErrorCode,
} from '../src/shared/git'
import { classifyWorktreeGitError, parseWorktreeList } from '../src/shared/worktrees'
import type { RepoRef } from '../src/shared/types'
import {
  CODE_MAX_BYTES,
  languageOfPath,
  normalizeRepoPath,
  type CodeDiff,
  type CodeSide,
} from '../src/shared/code'

const FIELD = '\x1f'
// %H parents author email time decorations subject
const PRETTY = ['%H', '%P', '%an', '%ae', '%at', '%D', '%s'].join('%x1f')

interface GitRun {
  code: number
  out: string
  err: string
}

async function runGit(args: string[], cwd?: string): Promise<GitRun> {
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
}

async function isDir(path: string): Promise<boolean> {
  try {
    return (await tjs.stat(path)).isDirectory
  } catch {
    return false
  }
}

function expandHome(target: string, home: string): string {
  if (target === '~') return home
  if (target.startsWith('~/')) return `${home}/${target.slice(2)}`
  return target
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0]?.trim() ?? ''
}

/** `HEAD -> main, origin/main, tag: v1.0.0` → typed decorations. */
function parseRefs(raw: string): CommitRef[] {
  const refs: CommitRef[] = []
  for (const part of raw.split(',')) {
    let name = part.trim()
    if (!name) continue
    if (name.startsWith('HEAD -> ')) {
      refs.push({ name: 'HEAD', kind: 'head' })
      name = name.slice('HEAD -> '.length).trim()
      refs.push({ name, kind: 'branch' })
      continue
    }
    if (name === 'HEAD') {
      refs.push({ name: 'HEAD', kind: 'head' })
      continue
    }
    if (name.startsWith('tag: ')) {
      refs.push({ name: name.slice(5).trim(), kind: 'tag' })
      continue
    }
    if (name.startsWith('refs/heads/')) name = name.slice('refs/heads/'.length)
    else if (name.startsWith('refs/remotes/')) name = name.slice('refs/remotes/'.length)
    else if (name.startsWith('refs/tags/')) {
      refs.push({ name: name.slice('refs/tags/'.length), kind: 'tag' })
      continue
    }
    refs.push({ name, kind: /^(origin|upstream)\//.test(name) ? 'remote' : 'branch' })
  }
  return refs
}

function parseCommits(stdout: string): GitCommit[] {
  const commits: GitCommit[] = []
  for (const line of stdout.split('\n')) {
    if (!line) continue
    const parts = line.split(FIELD)
    if (parts.length < 7) continue
    const [hash, rawParents, author, email, time, refs, ...rest] = parts
    commits.push({
      hash,
      parents: rawParents.split(' ').filter(Boolean),
      author,
      email,
      time: Number(time) || 0,
      refs: parseRefs(refs ?? ''),
      // %s is last so a subject containing the separator still reads whole
      subject: rest.join(FIELD),
    })
  }
  return commits
}

async function readGraph(dir: string, repo: RepoRef, synced: boolean): Promise<GitGraph> {
  const log = await runGit(
    ['-C', dir, 'log', '--all', '--date-order', `--max-count=${MAX_COMMITS}`, `--pretty=format:${PRETTY}`],
    dir,
  )
  if (log.code !== 0) {
    return {
      ok: false,
      error: firstLine(log.err) || 'git log failed',
      kind: repo.kind,
      target: repo.target,
      path: dir,
      commits: [],
    }
  }
  const head = await runGit(['-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD'])
  const branch = head.code === 0 ? firstLine(head.out) : null
  return {
    ok: true,
    kind: repo.kind,
    target: repo.target,
    path: dir,
    branch: branch && branch !== 'HEAD' ? branch : null,
    commits: parseCommits(log.out),
    synced,
    fetchedAt: new Date().toISOString(),
  }
}

/** A local folder: whatever git finds (work tree, bare clone, submodule). */
async function localGraph(target: string, home: string, repo: RepoRef): Promise<GitGraph> {
  const dir = expandHome(target, home)
  if (!(await isDir(dir))) {
    return { ok: false, error: `Not a folder: ${dir}`, kind: repo.kind, target, commits: [] }
  }
  const probe = await runGit(['-C', dir, 'rev-parse', '--git-dir'])
  if (probe.code !== 0) {
    return {
      ok: false,
      error: `${dir} is not a git repository`,
      kind: repo.kind,
      target,
      path: dir,
      commits: [],
    }
  }
  return readGraph(dir, repo, false)
}

/**
 * A remote URL: cloned once into the app cache as a bare, blobless repo, then
 * fetched on each refresh. `synced` tells the UI the click reached the network.
 */
async function remoteGraph(target: string, cacheDir: string, repo: RepoRef): Promise<GitGraph> {
  const dir = `${cacheDir}/git-${repoSyncKey(repo)}`
  const existing = await isDir(`${dir}/objects`)
  if (!existing) {
    const clone = await runGit([
      'clone',
      '--bare',
      '--filter=blob:none',
      '--quiet',
      target,
      dir,
    ])
    if (clone.code !== 0) {
      return {
        ok: false,
        error: firstLine(clone.err) || 'git clone failed',
        kind: repo.kind,
        target,
        commits: [],
      }
    }
    return readGraph(dir, repo, true)
  }

  const fetch = await runGit(['-C', dir, 'fetch', '--all', '--prune', '--tags', '--quiet'])
  if (fetch.code !== 0) {
    return {
      ok: false,
      error: firstLine(fetch.err) || 'git fetch failed',
      kind: repo.kind,
      target,
      path: dir,
      commits: [],
    }
  }
  return readGraph(dir, repo, true)
}

/**
 * Stage 28 — the newest commit time per project, for the idle-project check.
 *
 * One `git log -1` per folder: cheap enough to run on launch, and it answers
 * the only question the check asks (“did anyone commit here lately?”). A folder
 * that is gone, not a repo, or a remote URL simply answers `null` and the
 * caller falls back to the task/project timestamps.
 */
export async function lastCommitTimes(
  refs: { id: string; target: string }[],
  home: string,
): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {}
  for (const ref of refs) {
    const dir = expandHome(String(ref.target ?? '').trim(), home)
    if (!dir || !(await isDir(dir))) {
      out[ref.id] = null
      continue
    }
    const run = await runGit(['log', '-1', '--format=%cI'], dir)
    out[ref.id] = run.code === 0 ? firstLine(run.out) || null : null
  }
  return out
}

/** Entry point behind `tiny.api.call('git:graph', …)`. */export async function gitGraph(repo: RepoRef, cacheDir: string, home: string): Promise<GitGraph> {
  const target = repo.target.trim()
  if (!target) {
    return { ok: false, error: 'No repository configured', kind: repo.kind, target, commits: [] }
  }
  try {
    if (repo.kind === 'remote') return await remoteGraph(target, cacheDir, { ...repo, target })
    return await localGraph(target, home, { ...repo, target })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      error: /ENOENT|No such file/i.test(message) ? 'git is not installed or not on PATH' : message,
      kind: repo.kind,
      target,
      commits: [],
    }
  }
}

/**
 * Where a commit is read from. Local repos are read in place; a remote repo is
 * only readable once `git:graph` cloned it into the app cache.
 */
async function repoDir(
  repo: RepoRef,
  cacheDir: string,
  home: string,
): Promise<{ dir: string } | { error: string }> {
  if (repo.kind === 'remote') {
    const dir = `${cacheDir}/git-${repoSyncKey(repo)}`
    if (!(await isDir(dir))) return { error: 'Refresh the tree once so the history is cached' }
    return { dir }
  }
  const dir = expandHome(repo.target, home)
  if (!(await isDir(dir))) return { error: `Not a folder: ${dir}` }
  const probe = await runGit(['-C', dir, 'rev-parse', '--git-dir'])
  if (probe.code !== 0) return { error: `${dir} is not a git repository` }
  return { dir }
}

const STATUS: Record<string, GitCommitFile['status']> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'renamed',
  T: 'modified',
}

/** `1\t2\tsrc/a.ts`, or `-\t-\tassets/icon.png` for a binary file. */
function parseNumstat(stdout: string) {
  const rows: { additions: number; deletions: number; binary: boolean; path: string }[] = []
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue
    const [adds, dels, ...rest] = line.split('\t')
    const path = rest.join('\t').trim()
    if (!path) continue
    const binary = adds === '-' || dels === '-'
    rows.push({
      additions: binary ? 0 : Number(adds) || 0,
      deletions: binary ? 0 : Number(dels) || 0,
      binary,
      path,
    })
  }
  return rows
}

/** `M\tsrc/a.ts`, `R100\told.ts\tnew.ts`. */
function parseNameStatus(stdout: string) {
  const rows: { status: GitCommitFile['status']; path: string }[] = []
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue
    const parts = line.split('\t')
    if (parts.length < 2) continue
    const status = STATUS[parts[0][0].toUpperCase()] ?? 'unknown'
    rows.push({ status, path: parts[parts.length - 1].trim() })
  }
  return rows
}

/**
 * Stage 14 — one commit in full for the right-hand pane: metadata, message
 * body and the diff summary. `git show` runs twice (numbers and statuses) and
 * the two lists are zipped by position, which is how git emits them.
 */
export async function gitCommitDetail(
  repo: RepoRef,
  hash: string,
  cacheDir: string,
  home: string,
): Promise<GitCommitDetail> {
  const rev = String(hash ?? '').trim()
  if (!/^[0-9a-fA-F]{4,40}$/.test(rev)) {
    return { ok: false, error: 'Not a commit hash', files: [], additions: 0, deletions: 0 }
  }
  const target = repo.target.trim()
  if (!target) return { ok: false, error: 'No repository configured', files: [], additions: 0, deletions: 0 }

  try {
    const where = await repoDir({ ...repo, target }, cacheDir, home)
    if ('error' in where) return { ok: false, error: where.error, files: [], additions: 0, deletions: 0 }
    const { dir } = where

    const head = await runGit(['-C', dir, 'show', '-s', '--no-color', '--pretty=format:%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1f%b', rev])
    if (head.code !== 0) {
      return {
        ok: false,
        error: firstLine(head.err) || 'git show failed',
        files: [],
        additions: 0,
        deletions: 0,
      }
    }
    const parts = head.out.split(FIELD)
    if (parts.length < 7) {
      return { ok: false, error: 'Unreadable commit', files: [], additions: 0, deletions: 0 }
    }
    const [full, rawParents, author, email, time, decorations] = parts
    const subject = parts[6] ?? ''
    const body = parts.slice(7).join(FIELD).trim()
    const commit: GitCommit = {
      hash: full,
      parents: rawParents.split(' ').filter(Boolean),
      author,
      email,
      time: Number(time) || 0,
      refs: parseRefs(decorations ?? ''),
      subject,
    }

    const [numbers, statuses] = await Promise.all([
      runGit(['-C', dir, 'show', '--no-color', '--format=', '--numstat', '-M', rev]),
      runGit(['-C', dir, 'show', '--no-color', '--format=', '--name-status', '-M', rev]),
    ])
    const counts = numbers.code === 0 ? parseNumstat(numbers.out) : []
    const kinds = statuses.code === 0 ? parseNameStatus(statuses.out) : []
    // The two lists come from the same diff, so index i is the same file; if a
    // rename makes one of them shorter, fall back to what each side knows.
    const files: GitCommitFile[] = counts.map((row, index) => {
      const kind = kinds[index]
      return {
        // A rename is reported as `old => new` by --numstat and as the new path
        // by --name-status, so the status side wins for that one.
        path: kind?.status === 'renamed' ? kind.path : row.path,
        status: kind?.status ?? 'modified',
        additions: row.additions,
        deletions: row.deletions,
        ...(row.binary ? { binary: true as const } : {}),
      }
    })
    for (let index = files.length; index < kinds.length; index += 1) {
      files.push({ path: kinds[index].path, status: kinds[index].status, additions: 0, deletions: 0 })
    }

    return {
      ok: true,
      commit,
      body,
      files,
      additions: files.reduce((sum, file) => sum + file.additions, 0),
      deletions: files.reduce((sum, file) => sum + file.deletions, 0),
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      error: /ENOENT|No such file/i.test(message) ? 'git is not installed or not on PATH' : message,
      files: [],
      additions: 0,
      deletions: 0,
    }
  }
}

/** Normalize a local repository path, stripping a trailing slash. */
function worktreeDir(repo: RepoRef, home: string): string {
  return expandHome(String(repo?.target ?? '').trim(), home).replace(/\/+$/, '') || '/'
}

function sameWorktreePath(a: string, b: string): boolean {
  return (a.replace(/\/+$/, '') || '/') === (b.replace(/\/+$/, '') || '/')
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await tjs.stat(path)
    return true
  } catch {
    return false
  }
}

/** One `git worktree list --porcelain` call, parsed (dirty stays false). */
async function listWorktrees(dir: string): Promise<{ code: number; err: string; trees: GitWorktree[] }> {
  const list = await runGit(['worktree', 'list', '--porcelain'], dir)
  if (list.code !== 0) {
    return { code: list.code, err: firstLine(list.err) || 'git worktree list failed', trees: [] }
  }
  return { code: 0, err: '', trees: parseWorktreeList(list.out) }
}

function worktreeFailure(code: WorktreeErrorCode, error: string, readAt: string): GitWorktreeResult {
  return { ok: false, code, error, worktrees: [], readAt }
}

async function worktreeSuccess(
  dir: string,
  home: string,
  extra: { worktreePath?: string; branch?: string } = {},
): Promise<GitWorktreeResult> {
  const after = await gitWorktrees({ kind: 'local', target: dir }, home)
  if (!after.ok) {
    return worktreeFailure('git_failed', after.error ?? 'git worktree list failed', after.readAt)
  }
  return { ...after, ok: true, ...extra }
}

/**
 * Stage 37 — every working tree of a local repository, read-only.
 *
 * `git worktree list --porcelain` prints one block per tree; parsing lives in
 * `src/shared/worktrees.ts` so it is unit-tested without spawning git. Dirty
 * state costs one `status` per existing non-bare, non-prunable tree.
 */
export async function gitWorktrees(
  repo: RepoRef,
  home: string,
): Promise<{ ok: boolean; error?: string; path?: string; worktrees: GitWorktree[]; readAt: string }> {
  const readAt = new Date().toISOString()
  const target = String(repo?.target ?? '').trim()
  if (repo?.kind === 'remote' || !target) {
    return { ok: false, error: 'A remote repository has no working trees', worktrees: [], readAt }
  }
  const dir = worktreeDir(repo, home)
  if (!(await isDir(dir))) {
    return { ok: false, error: `Not a folder: ${dir}`, worktrees: [], readAt }
  }

  const listed = await listWorktrees(dir)
  if (listed.code !== 0) {
    return { ok: false, error: listed.err, worktrees: [], readAt }
  }

  for (const tree of listed.trees) {
    if (!tree.bare && !tree.prunable && (await isDir(tree.path))) {
      const status = await runGit(['status', '--porcelain'], tree.path)
      tree.dirty = status.code === 0 && status.out.trim().length > 0
    }
  }

  return {
    ok: true,
    path: listed.trees.find((tree) => tree.isMain)?.path ?? dir,
    worktrees: listed.trees,
    readAt,
  }
}

/**
 * Stage 83 — create a linked worktree. Explicit only: the caller passes a
 * branch name (and optionally an explicit folder). An existing local branch is
 * attached, a new branch starts at the main tree's HEAD. Refuses a branch that
 * is already checked out or a folder that already exists; never runs with
 * `--force`.
 */
export async function gitWorktreeCreate(
  repo: RepoRef,
  input: { branch?: string; path?: string } = {},
  home = '',
): Promise<GitWorktreeResult> {
  const readAt = new Date().toISOString()
  const target = String(repo?.target ?? '').trim()
  if (repo?.kind === 'remote' || !target) {
    return worktreeFailure('remote', 'A remote repository has no working trees', readAt)
  }
  const dir = worktreeDir(repo, home)
  if (!(await isDir(dir))) return worktreeFailure('not_found', `Not a folder: ${dir}`, readAt)

  const branch = String(input?.branch ?? '').trim()
  if (!branch) return worktreeFailure('branch_invalid', 'Branch name is required', readAt)

  const listed = await listWorktrees(dir)
  if (listed.code !== 0) return worktreeFailure('git_failed', listed.err, readAt)
  const mainPath = listed.trees.find((tree) => tree.isMain)?.path ?? dir

  const occupied = listed.trees.find((tree) => tree.branch === branch)
  if (occupied) {
    return worktreeFailure(
      'branch_checked_out',
      `Branch ${branch} is already checked out at ${occupied.path}`,
      readAt,
    )
  }

  const refCheck = await runGit(['check-ref-format', '--branch', branch], mainPath)
  if (refCheck.code !== 0) {
    return worktreeFailure(
      'branch_invalid',
      firstLine(refCheck.err) || `Not a valid branch name: ${branch}`,
      readAt,
    )
  }

  let path = expandHome(String(input?.path ?? '').trim(), home).replace(/\/+$/, '')
  if (!path) {
    path = `${mainPath}-${branch.replace(/[^A-Za-z0-9._-]+/g, '-')}`
  } else if (!path.startsWith('/')) {
    const parent = mainPath.slice(0, mainPath.lastIndexOf('/')) || '/'
    path = `${parent}/${path.replace(/^\.\//, '')}`
  }
  if (await pathExists(path)) {
    return worktreeFailure('path_exists', `Path already exists: ${path}`, readAt)
  }

  const exists = await runGit(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], mainPath)
  const args =
    exists.code === 0
      ? ['worktree', 'add', path, branch]
      : ['worktree', 'add', '-b', branch, path]
  const added = await runGit(args, mainPath)
  if (added.code !== 0) {
    return worktreeFailure(
      classifyWorktreeGitError(added.err),
      firstLine(added.err) || 'git worktree add failed',
      readAt,
    )
  }
  return worktreeSuccess(mainPath, home, { worktreePath: path, branch })
}

/**
 * Stage 83 — remove a linked worktree without touching user changes. Main,
 * locked, prunable and dirty trees are refused with structured codes; no
 * `--force` path exists. The branch itself is kept.
 */
export async function gitWorktreeRemove(
  repo: RepoRef,
  input: { path?: string } = {},
  home = '',
): Promise<GitWorktreeResult> {
  const readAt = new Date().toISOString()
  const target = String(repo?.target ?? '').trim()
  if (repo?.kind === 'remote' || !target) {
    return worktreeFailure('remote', 'A remote repository has no working trees', readAt)
  }
  const dir = worktreeDir(repo, home)
  if (!(await isDir(dir))) return worktreeFailure('not_found', `Not a folder: ${dir}`, readAt)

  const wanted = expandHome(String(input?.path ?? '').trim(), home).replace(/\/+$/, '')
  if (!wanted) return worktreeFailure('not_found', 'Worktree path is required', readAt)

  const listed = await listWorktrees(dir)
  if (listed.code !== 0) return worktreeFailure('git_failed', listed.err, readAt)
  const mainPath = listed.trees.find((tree) => tree.isMain)?.path ?? dir
  const tree = listed.trees.find((item) => sameWorktreePath(item.path, wanted))
  if (!tree) return worktreeFailure('not_found', `No worktree at ${wanted}`, readAt)
  if (tree.isMain) return worktreeFailure('is_main', 'The main worktree cannot be removed', readAt)
  if (tree.prunable) {
    return worktreeFailure(
      'prunable',
      'The folder is gone; use prune to clear the stale worktree entry',
      readAt,
    )
  }
  if (tree.locked) {
    return worktreeFailure('locked', `Worktree is locked: ${tree.locked}`, readAt)
  }
  if (!(await isDir(tree.path))) {
    return worktreeFailure('prunable', `The folder is gone: ${tree.path}`, readAt)
  }

  const status = await runGit(['status', '--porcelain'], tree.path)
  if (status.code !== 0) {
    return worktreeFailure('git_failed', firstLine(status.err) || 'git status failed', readAt)
  }
  if (status.out.trim().length > 0) {
    return worktreeFailure(
      'dirty',
      'The worktree has uncommitted changes; commit or discard them before removing it',
      readAt,
    )
  }

  const removed = await runGit(['worktree', 'remove', tree.path], mainPath)
  if (removed.code !== 0) {
    return worktreeFailure(
      classifyWorktreeGitError(removed.err),
      firstLine(removed.err) || 'git worktree remove failed',
      readAt,
    )
  }
  return worktreeSuccess(mainPath, home)
}

/** Stage 83 — clear stale metadata for worktrees whose folders are gone. */
export async function gitWorktreePrune(repo: RepoRef, home = ''): Promise<GitWorktreeResult> {
  const readAt = new Date().toISOString()
  const target = String(repo?.target ?? '').trim()
  if (repo?.kind === 'remote' || !target) {
    return worktreeFailure('remote', 'A remote repository has no working trees', readAt)
  }
  const dir = worktreeDir(repo, home)
  if (!(await isDir(dir))) return worktreeFailure('not_found', `Not a folder: ${dir}`, readAt)

  const listed = await listWorktrees(dir)
  if (listed.code !== 0) return worktreeFailure('git_failed', listed.err, readAt)
  const mainPath = listed.trees.find((tree) => tree.isMain)?.path ?? dir

  const pruned = await runGit(['worktree', 'prune'], mainPath)
  if (pruned.code !== 0) {
    return worktreeFailure(
      classifyWorktreeGitError(pruned.err),
      firstLine(pruned.err) || 'git worktree prune failed',
      readAt,
    )
  }
  return worktreeSuccess(mainPath, home)
}

/* ── Stage 42 — one file's two versions at a commit (the review diff) ─────── */

/** Never pull a blob bigger than this into memory just to say "too big". */
const BLOB_HARD_LIMIT = 2_000_000

const decoder2 = new TextDecoder()

interface Blob {
  code: number
  bytes: Uint8Array
}

/** `git show <spec>` as bytes (nothing here goes through a shell). */
async function readBlob(dir: string, spec: string): Promise<Blob> {
  const proc = tjs.spawn(['git', '-C', dir, 'show', spec], {
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [bytes, , status] = await Promise.all([
    proc.stdout ? proc.stdout.bytes() : Promise.resolve(new Uint8Array()),
    proc.stderr ? proc.stderr.text() : Promise.resolve(''),
    proc.wait(),
  ])
  return { code: status.exit_status, bytes }
}

/** `git cat-file -s <spec>` → size, or null when the object does not exist. */
async function blobSize(dir: string, spec: string): Promise<number | null> {
  const run = await runGit(['-C', dir, 'cat-file', '-s', spec])
  if (run.code !== 0) return null
  const size = Number(run.out.trim())
  return Number.isFinite(size) ? size : null
}

/** Decode one revision of a file; `null` when it does not exist there. */
function toSide(bytes: Uint8Array, size: number): CodeSide {
  const binary = bytes.subarray(0, 8192).includes(0)
  const cut = bytes.byteLength > CODE_MAX_BYTES
  return {
    text: binary ? '' : decoder2.decode(cut ? bytes.subarray(0, CODE_MAX_BYTES) : bytes),
    bytes: size,
    binary,
  }
}

/**
 * The two versions of `rel` around `hash`, for the review dialog.
 *
 * `null` on the before side is a file the commit added (or a root commit, whose
 * `hash^` does not resolve); `null` after a deleted file. Everything is bounded:
 * a blob over the hard limit is not read at all, one over the display cap is
 * cut, and a NUL in the head means binary — the same rules the code view uses.
 */
export async function gitFileDiff(
  repo: RepoRef,
  rel: string,
  hash: string,
  cacheDir: string,
  home: string,
): Promise<CodeDiff> {
  const rev = String(hash ?? '').trim()
  const clean = normalizeRepoPath(String(rel ?? ''))
  const empty: CodeDiff = { ok: false, rel: String(rel ?? ''), hash: rev, before: null, after: null, truncated: false }
  if (!/^[0-9a-fA-F]{4,40}$/.test(rev)) return { ...empty, error: 'Not a commit hash' }
  if (clean === null) return { ...empty, error: 'Path is outside the project folder' }
  if (!clean) return { ...empty, error: 'A file path is required' }
  if (!repo.target.trim()) return { ...empty, error: 'No repository configured' }

  try {
    const where = await repoDir(repo, cacheDir, home)
    if ('error' in where) return { ...empty, error: where.error }
    const { dir } = where

    const readSide = async (spec: string): Promise<{ side: CodeSide | null; truncated: boolean }> => {
      const size = await blobSize(dir, spec)
      if (size === null) return { side: null, truncated: false }
      if (size > BLOB_HARD_LIMIT) {
        return { side: { text: '', bytes: size, binary: false }, truncated: true }
      }
      const blob = await readBlob(dir, spec)
      if (blob.code !== 0) return { side: null, truncated: false }
      return { side: toSide(blob.bytes, size), truncated: size > CODE_MAX_BYTES }
    }

    const [after, before] = await Promise.all([
      readSide(`${rev}:${clean}`),
      readSide(`${rev}^:${clean}`),
    ])
    if (!after.side && !before.side) {
      return { ...empty, error: `${clean} is not part of ${rev}` }
    }
    return {
      ok: true,
      rel: clean,
      hash: rev,
      before: before.side,
      after: after.side,
      truncated: before.truncated || after.truncated,
    }
  } catch (error) {
    return { ...empty, error: error instanceof Error ? error.message : String(error) }
  }
}

/** The language hint the diff viewer shows next to the file name. */
export function languageOfFile(rel: string): string {
  return languageOfPath(rel)
}
