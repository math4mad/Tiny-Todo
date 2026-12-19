// Stage 80 — M3 auto evidence: run manifest normalization, summary and merge.
//
// Everything here is metadata only: git shas/branch/dirty, env version strings,
// a lockfile digest, tool-call name counts and diff counts. No stdout/stderr,
// no tool arguments, no package lists.
import type {
  RunDiffEvidence,
  RunEnvVersions,
  RunManifest,
  RunToolCallCount,
  RunVerification,
  RunWorkspace,
  RunWorkspaceCleanup,
} from './types'

export const RUN_MANIFEST_TOOL_LIMIT = 20
export const RUN_MANIFEST_NAME_LIMIT = 80
export const RUN_MANIFEST_ENV_LIMIT = 80
export const RUN_MANIFEST_DIGEST_LIMIT = 80
export const RUN_WORKSPACE_PATH_LIMIT = 400
export const RUN_WORKSPACE_BRANCH_LIMIT = 160

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function count(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0
}

function nullableBool(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

function nullableStr(value: unknown, max: number): string | null {
  const clean = str(value, max)
  return clean ? clean : null
}

function normalizeDiff(raw: unknown): RunDiffEvidence | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const files = count(record.files)
  const insertions = count(record.insertions)
  const deletions = count(record.deletions)
  return { files, insertions, deletions }
}

function normalizeEnv(raw: unknown): RunEnvVersions {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    node: str(record.node, RUN_MANIFEST_ENV_LIMIT),
    pi: str(record.pi, RUN_MANIFEST_ENV_LIMIT),
    app: str(record.app, RUN_MANIFEST_ENV_LIMIT),
  }
}

function normalizeToolCalls(raw: unknown): RunToolCallCount[] {
  if (!Array.isArray(raw)) return []
  const out: RunToolCallCount[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const name = str(record.name, RUN_MANIFEST_NAME_LIMIT)
    if (!name) continue
    const total = count(record.total)
    const ok = count(record.ok)
    const error = count(record.error)
    if (total <= 0 && ok <= 0 && error <= 0) continue
    out.push({ name, total: Math.max(total, ok + error), ok, error })
    if (out.length >= RUN_MANIFEST_TOOL_LIMIT) break
  }
  return out
}

const WORKSPACE_CLEANUPS: readonly RunWorkspaceCleanup[] = [
  'active',
  'kept',
  'cleaned',
  'rolled_back',
  'shared',
]

export function normalizeRunWorkspace(raw: unknown): RunWorkspace | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const path = str(record.path, RUN_WORKSPACE_PATH_LIMIT)
  if (!path) return null
  const mode = record.mode === 'worktree' ? 'worktree' : 'shared'
  const cleanup: RunWorkspaceCleanup =
    mode === 'shared'
      ? 'shared'
      : WORKSPACE_CLEANUPS.includes(record.cleanup as RunWorkspaceCleanup)
        ? (record.cleanup as RunWorkspaceCleanup)
        : 'kept'
  const rolledBackAt =
    typeof record.rolledBackAt === 'string' && !Number.isNaN(Date.parse(record.rolledBackAt))
      ? record.rolledBackAt
      : null
  return {
    mode,
    path,
    branch: nullableStr(record.branch, RUN_WORKSPACE_BRANCH_LIMIT),
    mainCwd: str(record.mainCwd, RUN_WORKSPACE_PATH_LIMIT) || path,
    baseSha: nullableStr(record.baseSha, 64),
    baseBranch: nullableStr(record.baseBranch, RUN_WORKSPACE_BRANCH_LIMIT),
    mainDirtyBefore: nullableBool(record.mainDirtyBefore),
    cleanup,
    autoCommitted: record.autoCommitted === true,
    rolledBackAt,
  }
}

export function normalizeRunManifest(raw: unknown): RunManifest | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const record = raw as Record<string, unknown>
  const cwd = str(record.cwd, 300)
  if (!cwd) return undefined
  const capturedAt =
    typeof record.capturedAt === 'string' && !Number.isNaN(Date.parse(record.capturedAt))
      ? record.capturedAt
      : new Date().toISOString()
  const manifest: RunManifest = {
    startSha: nullableStr(record.startSha, 64),
    endSha: nullableStr(record.endSha, 64),
    branch: nullableStr(record.branch, 120),
    dirtyBefore: nullableBool(record.dirtyBefore),
    dirtyAfter: nullableBool(record.dirtyAfter),
    cwd,
    env: normalizeEnv(record.env),
    dependencyDigest: nullableStr(record.dependencyDigest, RUN_MANIFEST_DIGEST_LIMIT),
    toolCalls: normalizeToolCalls(record.toolCalls),
    diff: normalizeDiff(record.diff),
    capturedAt,
  }
  const workspace = normalizeRunWorkspace(record.workspace)
  if (workspace) manifest.workspace = workspace
  return manifest
}

export interface RepoSnapshot {
  sha: string | null
  branch: string | null
  dirty: boolean | null
  diff?: RunDiffEvidence | null
}

export interface BuildManifestInput {
  cwd: string
  start?: RepoSnapshot | null
  end?: RepoSnapshot | null
  appVersion?: string
  env?: Partial<RunEnvVersions>
  dependencyDigest?: string | null
  tools?: { name: string; status: string }[]
  workspace?: RunWorkspace | null
  capturedAt?: string
}

/** Summarize raw tool events: starts = total, end = ok, error = error. */
export function summarizeToolCalls(
  tools: { name?: unknown; status?: unknown }[] | null | undefined,
): RunToolCallCount[] {
  const map = new Map<string, RunToolCallCount>()
  for (const item of tools ?? []) {
    if (!item || typeof item !== 'object') continue
    const name = str(item.name, RUN_MANIFEST_NAME_LIMIT)
    if (!name) continue
    let entry = map.get(name)
    if (!entry) {
      entry = { name, total: 0, ok: 0, error: 0 }
      map.set(name, entry)
    }
    if (item.status === 'start') entry.total += 1
    else if (item.status === 'end') entry.ok += 1
    else if (item.status === 'error') entry.error += 1
  }
  return [...map.values()]
    .map((entry) => ({
      ...entry,
      total: Math.max(entry.total, entry.ok + entry.error),
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .slice(0, RUN_MANIFEST_TOOL_LIMIT)
}

export function buildRunManifest(input: BuildManifestInput): RunManifest {
  const start = input.start ?? null
  const end = input.end ?? null
  const manifest: RunManifest = {
    startSha: start?.sha ?? null,
    endSha: end?.sha ?? null,
    branch: end?.branch ?? start?.branch ?? null,
    dirtyBefore: start?.dirty ?? null,
    dirtyAfter: end?.dirty ?? null,
    cwd: str(input.cwd, 300),
    env: {
      node: str(input.env?.node ?? '', RUN_MANIFEST_ENV_LIMIT),
      pi: str(input.env?.pi ?? '', RUN_MANIFEST_ENV_LIMIT),
      app: str(input.env?.app ?? input.appVersion ?? '', RUN_MANIFEST_ENV_LIMIT),
    },
    dependencyDigest: input.dependencyDigest
      ? str(input.dependencyDigest, RUN_MANIFEST_DIGEST_LIMIT)
      : null,
    toolCalls: summarizeToolCalls(input.tools),
    diff: normalizeDiff(end?.diff ?? null),
    capturedAt: input.capturedAt ?? new Date().toISOString(),
  }
  if (input.workspace) {
    const workspace = normalizeRunWorkspace(input.workspace)
    if (workspace) manifest.workspace = workspace
  }
  return manifest
}

/** Result of an explicit user-confirmed rollback of a failed run workspace. */
export interface RunWorkspaceRollbackResult {
  ok: boolean
  error?: string
  rolledBackAt?: string
}

/** Turn an auto-collected manifest into a run verification (source 'run'). */
export function verificationFromManifest(manifest: RunManifest): RunVerification {
  return {
    commands: [],
    tests: null,
    failures: [],
    diff: manifest.diff ?? null,
    source: 'run',
    recordedAt: manifest.capturedAt,
    manifest,
  }
}

/**
 * Autopilot finish: attach the manifest to whatever evidence the agent already
 * reported during the run. Agent commands/tests/failures are kept; the auto
 * diff/manifest fills gaps and never overwrites agent evidence.
 */
export function mergeManifestIntoVerification(
  existing: RunVerification | null,
  manifest: RunManifest,
): RunVerification {
  if (!existing) return verificationFromManifest(manifest)
  const hasAgentEvidence =
    existing.commands.length > 0 ||
    existing.tests !== null ||
    existing.failures.length > 0 ||
    existing.source === 'agent' ||
    existing.source === 'manual'
  return {
    commands: existing.commands,
    tests: existing.tests,
    failures: existing.failures,
    diff: existing.diff ?? manifest.diff ?? null,
    source: hasAgentEvidence ? existing.source : 'run',
    recordedAt: manifest.capturedAt,
    manifest,
  }
}

/**
 * MCP record_verification: merge agent-reported fields into existing evidence
 * while preserving the auto manifest (and any auto diff) from the run.
 */
export function mergeAgentIntoVerification(
  existing: RunVerification | null,
  incoming: RunVerification,
): RunVerification {
  if (!existing) return incoming
  return {
    ...incoming,
    commands: incoming.commands.length > 0 ? incoming.commands : existing.commands,
    tests: incoming.tests ?? existing.tests,
    failures: incoming.failures.length > 0 ? incoming.failures : existing.failures,
    diff: incoming.diff ?? existing.diff ?? null,
    manifest: incoming.manifest ?? existing.manifest,
  }
}

/** Parse `git diff --numstat` into file/line counts. */
export function parseNumstat(output: string): RunDiffEvidence | null {
  let files = 0
  let insertions = 0
  let deletions = 0
  for (const line of output.split('\n')) {
    if (!line.trim()) continue
    const parts = line.split('\t')
    if (parts.length < 3) continue
    files += 1
    const add = Number(parts[0])
    const del = Number(parts[1])
    if (Number.isFinite(add) && add > 0) insertions += Math.trunc(add)
    if (Number.isFinite(del) && del > 0) deletions += Math.trunc(del)
  }
  return files > 0 ? { files, insertions, deletions } : null
}
