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
} from '../src/shared/git'
import type { RepoRef } from '../src/shared/types'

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

/**
 * Stage 37 — every working tree of a local repository, read-only.
 *
 * `git worktree list --porcelain` prints one block per tree:
 *   worktree <path> / HEAD <sha> / branch refs/heads/<name> | detached
 *   [bare] [locked [reason]] [prunable]
 * The first block is the main tree. Dirty state costs one `status` per tree.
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
  const dir = expandHome(target, home)
  if (!(await isDir(dir))) {
    return { ok: false, error: `Not a folder: ${dir}`, worktrees: [], readAt }
  }

  const list = await runGit(['worktree', 'list', '--porcelain'], dir)
  if (list.code !== 0) {
    return {
      ok: false,
      error: firstLine(list.err) || 'git worktree list failed',
      worktrees: [],
      readAt,
    }
  }

  const blocks = list.out.split('\n\n')
  const trees: GitWorktree[] = []
  for (const block of blocks) {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean)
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
      } else if (line.startsWith('prunable')) {
        tree.prunable = true
      }
    }
    if (!tree.path) continue
    if (!tree.bare && !tree.prunable && (await isDir(tree.path))) {
      const status = await runGit(['status', '--porcelain'], tree.path)
      tree.dirty = status.code === 0 && status.out.trim().length > 0
    }
    trees.push(tree)
  }

  return {
    ok: true,
    path: trees.find((tree) => tree.isMain)?.path ?? dir,
    worktrees: trees,
    readAt,
  }
}
