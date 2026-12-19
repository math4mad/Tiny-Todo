// Stage 80 — M3 auto evidence capture for pi runs.
//
// Captures a metadata-only manifest around one seat run: git start/end state,
// diff stats vs start, environment versions, lockfile digest and tool-call
// counts. No stdout/stderr, no tool arguments, no dependency list bodies.
import type { RunDiffEvidence, RunManifest, RunWorkspace } from '../src/shared/types'
import { buildRunManifest, parseNumstat, type RepoSnapshot } from '../src/shared/runManifest'

const LOCKFILES = [
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
]

const starts = new Map<string, Promise<RepoSnapshot | null>>()
const versionCache = new Map<string, Promise<string>>()

/** Test hook: clear cached start snapshots and version probes. */
export function resetRunManifestCaches(): void {
  starts.clear()
  versionCache.clear()
}

interface CmdResult {
  code: number
  out: string
}

async function runCmd(args: string[], cwd?: string): Promise<CmdResult> {
  try {
    const proc = tjs.spawn(args, {
      ...(cwd ? { cwd } : {}),
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [out, , status] = await Promise.all([
      proc.stdout ? proc.stdout.text() : Promise.resolve(''),
      proc.stderr ? proc.stderr.text() : Promise.resolve(''),
      proc.wait(),
    ])
    return { code: status.exit_status, out }
  } catch {
    return { code: 1, out: '' }
  }
}

async function toolVersion(cmd: string, args: string[]): Promise<string> {
  const key = `${cmd} ${args.join(' ')}`
  const cached = versionCache.get(key)
  if (cached) return cached
  const promise = runCmd([cmd, ...args])
    .then((result) => {
      if (result.code !== 0) return ''
      const first = result.out.trim().split('\n')[0]?.trim() ?? ''
      return first.replace(/^v/i, '').slice(0, 40)
    })
    .catch(() => '')
  versionCache.set(key, promise)
  return promise
}

function parseNumstatSafe(out: string): RunDiffEvidence | null {
  return parseNumstat(out)
}

/** Read git state for a run window. `diffBase` is the run's start sha (or HEAD fallback). */
export async function captureRepoSnapshot(
  cwd: string,
  diffBase: string | null,
): Promise<RepoSnapshot | null> {
  const probe = await runCmd(['git', '-C', cwd, 'rev-parse', '--git-dir'])
  if (probe.code !== 0) return null
  const [shaRes, branchRes, statusRes, diffRes] = await Promise.all([
    runCmd(['git', '-C', cwd, 'rev-parse', 'HEAD']),
    runCmd(['git', '-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD']),
    runCmd(['git', '-C', cwd, 'status', '--porcelain']),
    diffBase ? runCmd(['git', '-C', cwd, 'diff', '--numstat', diffBase]) : Promise.resolve({ code: 1, out: '' }),
  ])
  const sha = shaRes.code === 0 ? shaRes.out.trim() || null : null
  const branchRaw = branchRes.code === 0 ? branchRes.out.trim() : ''
  const branch = branchRaw && branchRaw !== 'HEAD' ? branchRaw : null
  const dirty = statusRes.code === 0 ? statusRes.out.trim().length > 0 : null
  const diff = diffRes.code === 0 ? parseNumstatSafe(diffRes.out) : null
  return { sha, branch, dirty, diff }
}

async function hashBytes(bytes: Uint8Array): Promise<string> {
  try {
    const mod = await import('tjs:hashing')
    const hash = mod.createHash('sha256')
    hash.update(bytes)
    return hash.digest().slice(0, 16)
  } catch {
    let value = 2166136261 >>> 0
    for (let index = 0; index < bytes.length; index += 1) {
      value ^= bytes[index]
      value = Math.imul(value, 16777619) >>> 0
    }
    return `fnv1a-${value.toString(16).padStart(8, '0')}`
  }
}

async function lockfileDigest(cwd: string): Promise<string | null> {
  for (const name of LOCKFILES) {
    const path = `${cwd}/${name}`
    try {
      const stat = await tjs.stat(path)
      if (!stat || stat.isDirectory) continue
      const bytes = await tjs.readFile(path)
      const digest = await hashBytes(bytes)
      return `sha256:${digest}`
    } catch {
      // try the next lockfile name
    }
  }
  return null
}

/** Start of a run: remember the git snapshot so end can diff against it. */
export function beginRunManifest(runId: string, cwd: string): void {
  if (!runId || !cwd) return
  if (starts.size > 50) {
    const oldest = starts.keys().next().value
    if (oldest) starts.delete(oldest)
  }
  starts.set(
    runId,
    captureRepoSnapshot(cwd, null).catch(() => null),
  )
}

export function cancelRunManifest(runId: string): void {
  starts.delete(runId)
}

/** End of a run: combine start + end + env + dependency digest + tool stats. */
export async function endRunManifest(
  runId: string,
  cwd: string,
  options: {
    appVersion?: string
    tools?: { name?: unknown; status?: unknown }[]
    /** Stage 84 — already-captured end snapshot (e.g. before cleanup) */
    end?: RepoSnapshot | null
    /** Stage 84 — run workspace metadata */
    workspace?: RunWorkspace | null
  } = {},
): Promise<RunManifest> {
  const pending = starts.get(runId)
  starts.delete(runId)
  const start = pending ? await pending : await captureRepoSnapshot(cwd, null).catch(() => null)
  const end =
    options.end !== undefined
      ? options.end
      : await captureRepoSnapshot(cwd, start?.sha ?? 'HEAD').catch(() => null)
  const appVersion = options.appVersion ?? ''
  const [node, pi] = await Promise.all([
    toolVersion('node', ['--version']),
    toolVersion('pi', ['--version']),
  ])
  const dependencyDigest = await lockfileDigest(cwd).catch(() => null)
  const tools = Array.isArray(options.tools)
    ? (options.tools.filter((item): item is { name: string; status: string } =>
        Boolean(item) && typeof item === 'object',
      ) as { name: string; status: string }[])
    : []
  return buildRunManifest({
    cwd,
    start,
    end,
    appVersion,
    env: { node, pi, app: appVersion },
    dependencyDigest,
    tools,
    workspace: options.workspace ?? null,
  })
}
