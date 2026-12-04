// Stage 7 — read a project's git history for the graph view.
//
// `git` runs as a subprocess with an argv array (never a shell), so a repo path
// or URL taken from the page can only ever be an argument, not a command.
import { MAX_COMMITS, repoSyncKey, type CommitRef, type GitCommit, type GitGraph } from '../src/shared/git'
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

/** Entry point behind `tiny.api.call('git:graph', …)`. */
export async function gitGraph(repo: RepoRef, cacheDir: string, home: string): Promise<GitGraph> {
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
