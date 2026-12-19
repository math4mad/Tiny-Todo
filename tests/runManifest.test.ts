import { describe, expect, it } from 'vitest'
import { normalizeLibrary, normalizeRunVerification } from '../src/shared/library'
import {
  buildRunManifest,
  mergeAgentIntoVerification,
  mergeManifestIntoVerification,
  normalizeRunManifest,
  normalizeRunWorkspace,
  parseNumstat,
  summarizeToolCalls,
  verificationFromManifest,
  type RepoSnapshot,
} from '../src/shared/runManifest'
import {
  hasRunEvidence,
  type RunManifest,
  type RunVerification,
  type RunWorkspace,
} from '../src/shared/types'

const T1 = '2026-12-19T08:00:00.000Z'

const manifest = (extra: Partial<RunManifest> = {}): RunManifest => ({
  startSha: 'aaaaaaa',
  endSha: 'bbbbbbb',
  branch: 'main',
  dirtyBefore: false,
  dirtyAfter: true,
  cwd: '/repo',
  env: { node: '22.0.0', pi: '1.10.0', app: '0.1.0' },
  dependencyDigest: 'sha256:abcdef0123456789',
  toolCalls: [{ name: 'read', total: 2, ok: 2, error: 0 }],
  diff: { files: 2, insertions: 10, deletions: 3 },
  capturedAt: T1,
  ...extra,
})

const verification = (extra: Partial<RunVerification> = {}): RunVerification => ({
  commands: [{ command: 'npm test', exitCode: 0, summary: 'ok' }],
  tests: { total: 10, passed: 10, failed: 0, summary: '10 passed' },
  diff: { files: 1, insertions: 4, deletions: 1 },
  failures: [],
  source: 'agent',
  recordedAt: T1,
  ...extra,
})

describe('run manifest helpers', () => {
  it('summarizes tool events by name into total/ok/error counts', () => {
    expect(
      summarizeToolCalls([
        { name: 'read', status: 'start' },
        { name: 'read', status: 'end' },
        { name: 'bash', status: 'start' },
        { name: 'bash', status: 'error' },
        { name: 'bash', status: 'start' },
        { name: 'bash', status: 'end' },
        { name: '  ', status: 'end' },
      ]),
    ).toEqual([
      { name: 'bash', total: 2, ok: 1, error: 1 },
      { name: 'read', total: 1, ok: 1, error: 0 },
    ])
  })

  it('builds a manifest from start/end snapshots and tool events', () => {
    const start: RepoSnapshot = { sha: 'aaaaaaa', branch: 'main', dirty: false }
    const end: RepoSnapshot = {
      sha: 'bbbbbbb',
      branch: 'main',
      dirty: true,
      diff: { files: 3, insertions: 12, deletions: 4 },
    }
    const built = buildRunManifest({
      cwd: '/repo',
      start,
      end,
      appVersion: '0.1.0',
      env: { node: '22.0.0', pi: '1.10.0', app: '0.1.0' },
      dependencyDigest: 'sha256:abc',
      tools: [
        { name: 'read', status: 'start' },
        { name: 'read', status: 'end' },
      ],
      capturedAt: T1,
    })
    expect(built).toEqual({
      startSha: 'aaaaaaa',
      endSha: 'bbbbbbb',
      branch: 'main',
      dirtyBefore: false,
      dirtyAfter: true,
      cwd: '/repo',
      env: { node: '22.0.0', pi: '1.10.0', app: '0.1.0' },
      dependencyDigest: 'sha256:abc',
      toolCalls: [{ name: 'read', total: 1, ok: 1, error: 0 }],
      diff: { files: 3, insertions: 12, deletions: 4 },
      capturedAt: T1,
    })
  })

  it('normalizes manifest input and drops invalid shapes', () => {
    expect(normalizeRunManifest(null)).toBeUndefined()
    expect(normalizeRunManifest({ cwd: '  ' })).toBeUndefined()
    const normalized = normalizeRunManifest({
      startSha: '  aaa  ',
      endSha: 'bbb',
      branch: ' main ',
      dirtyBefore: 'yes',
      dirtyAfter: true,
      cwd: '  /repo  ',
      env: { node: ' v22 ', pi: 3, app: '0.1.0' },
      dependencyDigest: 'x'.repeat(200),
      toolCalls: [{ name: ' read ', total: 2, ok: 1, error: 1 }, { name: '', total: 1 }],
      diff: { files: 2, insertions: 3, deletions: 4 },
      capturedAt: T1,
    })
    expect(normalized).toMatchObject({
      startSha: 'aaa',
      endSha: 'bbb',
      branch: 'main',
      dirtyBefore: null,
      dirtyAfter: true,
      cwd: '/repo',
      env: { node: 'v22', pi: '', app: '0.1.0' },
      toolCalls: [{ name: 'read', total: 2, ok: 1, error: 1 }],
      diff: { files: 2, insertions: 3, deletions: 4 },
      capturedAt: T1,
    })
    expect(normalized?.dependencyDigest?.length).toBe(80)
  })

  it('preserves manifest + source run through library normalization and counts as evidence', () => {
    const lib = normalizeLibrary({
      agentRuns: [
        {
          id: 'r1',
          taskId: 't1',
          status: 'ok',
          verification: { source: 'run', recordedAt: T1, manifest: manifest() },
        },
      ],
    })
    const run = lib.agentRuns[0]
    expect(run.verification?.source).toBe('run')
    expect(run.verification?.manifest).toMatchObject({
      startSha: 'aaaaaaa',
      toolCalls: [{ name: 'read', total: 2, ok: 2, error: 0 }],
      diff: { files: 2, insertions: 10, deletions: 3 },
    })
    expect(hasRunEvidence(run)).toBe(true)
    const old = normalizeRunVerification({
      commands: [],
      tests: null,
      diff: null,
      source: 'nonsense',
      recordedAt: T1,
    })
    expect(old?.source).toBe('agent')
    expect(old?.manifest).toBeUndefined()
  })

  it('merges auto manifest into existing agent evidence without overwriting it', () => {
    const autoOnly = verificationFromManifest(manifest())
    expect(autoOnly).toMatchObject({
      source: 'run',
      commands: [],
      tests: null,
      failures: [],
      diff: { files: 2, insertions: 10, deletions: 3 },
      manifest: { startSha: 'aaaaaaa' },
    })

    const existingAgent = verification()
    const merged = mergeManifestIntoVerification(existingAgent, manifest())
    expect(merged.source).toBe('agent')
    expect(merged.commands).toEqual(existingAgent.commands)
    expect(merged.tests).toEqual(existingAgent.tests)
    expect(merged.diff).toEqual(existingAgent.diff)
    expect(merged.manifest?.startSha).toBe('aaaaaaa')

    const existingAuto = verificationFromManifest(manifest())
    const mergedAgent = mergeAgentIntoVerification(existingAuto, verification({ diff: null }))
    expect(mergedAgent.source).toBe('agent')
    expect(mergedAgent.commands[0].command).toBe('npm test')
    expect(mergedAgent.tests?.passed).toBe(10)
    expect(mergedAgent.diff).toEqual({ files: 2, insertions: 10, deletions: 3 })
    expect(mergedAgent.manifest?.startSha).toBe('aaaaaaa')
  })

  it('normalizes per-run worktree metadata and keeps it through manifests and library rows', () => {
    const workspace: RunWorkspace = {
      mode: 'worktree',
      path: '/repo-run-abc',
      branch: 'agent/run-abc',
      mainCwd: '/repo',
      baseSha: 'aaaaaaa',
      baseBranch: 'main',
      mainDirtyBefore: true,
      cleanup: 'kept',
      autoCommitted: true,
      rolledBackAt: null,
    }
    expect(
      normalizeRunWorkspace({
        mode: 'worktree',
        path: ' /repo-run-abc ',
        branch: ' agent/run-abc ',
        cleanup: 'nonsense',
        autoCommitted: 'yes',
        rolledBackAt: 'not-a-date',
      }),
    ).toMatchObject({
      mode: 'worktree',
      path: '/repo-run-abc',
      branch: 'agent/run-abc',
      mainCwd: '/repo-run-abc',
      cleanup: 'kept',
      autoCommitted: false,
      rolledBackAt: null,
    })
    expect(normalizeRunWorkspace({ mode: 'worktree' })).toBeNull()
    expect(normalizeRunWorkspace({ mode: 'shared', path: '/repo' })?.cleanup).toBe('shared')

    const built = buildRunManifest({ cwd: workspace.path, workspace, capturedAt: T1 })
    expect(built.workspace).toMatchObject({
      mode: 'worktree',
      path: '/repo-run-abc',
      branch: 'agent/run-abc',
      cleanup: 'kept',
    })
    expect(buildRunManifest({ cwd: '/repo' }).workspace).toBeUndefined()

    const normalized = normalizeRunManifest({
      cwd: workspace.path,
      workspace: { ...workspace, cleanup: 'rolled_back', rolledBackAt: T1 },
      capturedAt: T1,
    })
    expect(normalized?.workspace).toMatchObject({
      cleanup: 'rolled_back',
      rolledBackAt: T1,
      mainDirtyBefore: true,
    })

    const lib = normalizeLibrary({
      agentRuns: [
        {
          id: 'r_ws',
          status: 'error',
          verification: { source: 'run', recordedAt: T1, manifest: built },
        },
      ],
    })
    expect(lib.agentRuns[0].verification?.manifest?.workspace).toMatchObject({
      mode: 'worktree',
      path: '/repo-run-abc',
      baseSha: 'aaaaaaa',
    })
  })

  it('parses git numstat, counting binary files without line counts', () => {
    expect(parseNumstat('')).toBeNull()
    expect(parseNumstat('3\t1\tsrc/a.ts\n-\t-\tassets/logo.png\n2\t0\tREADME.md\n')).toEqual({
      files: 3,
      insertions: 5,
      deletions: 1,
    })
    expect(parseNumstat('bad line\n')).toBeNull()
  })
})
