import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import { normalizeRunProgress } from '../src/shared/runProgress'
import { collectInFlightRuns } from '../src/shared/inFlight'
import { SEAT_RUN_STALE_MS } from '../src/shared/execution'
import { messages } from '../src/i18n/translations'
import { handleRuns } from '../backend/mcp/tools/runs'
import { RpcToolError } from '../backend/mcp/types'
import type { Json, McpOptions, McpStore, ToolCallContext } from '../backend/mcp/types'
import type { Library } from '../src/shared/types'

const T1 = '2026-12-19T08:00:00.000Z'
const T2 = '2026-12-19T09:00:00.000Z'
const STAMP = '2026-12-19T10:00:00.000Z'

const run = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  taskId: 't1',
  projectId: 'p1',
  agentName: 'pi',
  modelId: 'pi',
  prompt: 'p',
  status: 'running',
  output: '',
  durationMs: 0,
  startedAt: T1,
  finishedAt: null,
  updatedAt: T1,
  ...extra,
})

function library(raw: Record<string, unknown> = {}): Library {
  return normalizeLibrary({
    projects: [{ id: 'p1', key: 'p1', title: 'Project P1', color: '#6d5efc' }],
    tasks: [
      {
        id: 't1',
        title: 'Task T1',
        projectId: 'p1',
        stage: 'doing',
        updatedAt: T1,
      },
    ],
    ...raw,
  })
}

const textOf = (result: Json | null) => {
  const content = (result as { content: { text: string }[] }).content
  return JSON.parse(content[0].text) as Record<string, unknown>
}

function makeContext(lib: Library, name: string, args: Json) {
  let current = lib
  const store: McpStore = {
    read: async () => current,
    write: async (mutate) => {
      current = mutate(current)
      return current
    },
  }
  const options: McpOptions = {
    store,
    token: 't',
    apiToken: 'a',
    port: 0,
    version: 'test',
  }
  const ctx: ToolCallContext = {
    name,
    args,
    library: current,
    stamp: STAMP,
    store,
    options,
    log: () => {},
  }
  return { ctx, read: () => current }
}

describe('normalizeRunProgress', () => {
  it('accepts valid states and clamps text/risks deterministically', () => {
    const progress = normalizeRunProgress(
      {
        state: 'testing',
        doing: '  running   tests  ',
        intent: 'fix failures',
        nextRisks: ['flaky test', 'flaky test', '  ', 'x'.repeat(300), 'risk 3', 'risk 4', 'risk 5', 'risk 6'],
        updatedAt: T2,
      },
      T1,
    )
    expect(progress).toEqual({
      state: 'testing',
      doing: 'running tests',
      intent: 'fix failures',
      nextRisks: ['flaky test', 'x'.repeat(200), 'risk 3', 'risk 4', 'risk 5'],
      updatedAt: T2,
    })
  })

  it('rejects missing or invalid states and falls back the timestamp', () => {
    expect(normalizeRunProgress(null)).toBeUndefined()
    expect(normalizeRunProgress({ state: 'thinking' })).toBeUndefined()
    expect(normalizeRunProgress({ state: 'blocked' }, T1)?.updatedAt).toBe(T1)
  })
})

describe('AgentRun.progress normalization', () => {
  it('keeps a valid progress object and drops invalid ones', () => {
    const lib = library({
      agentRuns: [
        run('r1', {
          progress: { state: 'editing', doing: '  patching  ', intent: 'next', nextRisks: ['a'], updatedAt: T2 },
        }),
        run('r2', { progress: { state: 'bogus' } }),
      ],
    })
    expect(lib.agentRuns.find((item) => item.id === 'r1')?.progress).toEqual({
      state: 'editing',
      doing: 'patching',
      intent: 'next',
      nextRisks: ['a'],
      updatedAt: T2,
    })
    expect(lib.agentRuns.find((item) => item.id === 'r2')?.progress).toBeUndefined()
  })
})

describe('collectInFlightRuns', () => {
  it('joins running runs to task/project and flags stale ones without counting decisions', () => {
    const now = Date.parse(T2)
    const lib = library({
      agentRuns: [
        run('r1', {
          taskId: 't1',
          projectId: 'p1',
          startedAt: new Date(now - 1000).toISOString(),
          progress: { state: 'exploring', doing: 'reading', intent: '', nextRisks: [], updatedAt: T2 },
        }),
        run('r2', {
          taskId: 'missing',
          projectId: null,
          startedAt: new Date(now - SEAT_RUN_STALE_MS - 1000).toISOString(),
        }),
        run('r3', { status: 'ok', taskId: 't1' }),
        run('r4', { deletedAt: T2 }),
      ],
    })
    const items = collectInFlightRuns(lib, now)
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      runId: 'r1',
      taskId: 't1',
      taskTitle: 'Task T1',
      projectId: 'p1',
      projectTitle: 'Project P1',
      stale: false,
    })
    expect(items[0].progress).toMatchObject({ state: 'exploring', doing: 'reading' })
    expect(items[1]).toMatchObject({ runId: 'r2', taskTitle: 'missing', stale: true })
  })
})

describe('report_run_progress MCP', () => {
  it('writes progress to the latest run of a card and returns it', async () => {
    const lib = library({
      agentRuns: [
        run('r1', { startedAt: T1 }),
        run('r2', { startedAt: T2 }),
      ],
    })
    const { ctx, read } = makeContext(lib, 'report_run_progress', {
      taskId: 't1',
      state: 'testing',
      doing: 'running vitest',
      intent: 'fix failing tests',
      nextRisks: ['flaky test'],
    })
    const payload = textOf(await handleRuns(ctx))
    expect(payload.runId).toBe('r2')
    expect(payload.progress).toMatchObject({
      state: 'testing',
      doing: 'running vitest',
      intent: 'fix failing tests',
      nextRisks: ['flaky test'],
      updatedAt: STAMP,
    })
    const updated = read().agentRuns.find((item) => item.id === 'r2')
    expect(updated?.progress?.state).toBe('testing')
    expect(read().agentRuns.find((item) => item.id === 'r1')?.progress).toBeUndefined()
  })

  it('rejects unknown targets and invalid states; list_runs includes progress', async () => {
    const lib = library({ agentRuns: [run('r1')] })
    const missing = makeContext(lib, 'report_run_progress', { runId: 'missing', state: 'editing' })
    await expect(handleRuns(missing.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const invalid = makeContext(lib, 'report_run_progress', { runId: 'r1', state: 'sleeping' })
    await expect(handleRuns(invalid.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const noTarget = makeContext(lib, 'report_run_progress', { state: 'editing' })
    await expect(handleRuns(noTarget.ctx)).rejects.toBeInstanceOf(RpcToolError)

    const withProgress = library({
      agentRuns: [run('r1', { progress: { state: 'blocked', doing: 'waiting', intent: '', nextRisks: [], updatedAt: T2 } })],
    })
    const ctx: ToolCallContext = {
      ...makeContext(withProgress, 'list_runs', {}).ctx,
    }
    const listed = textOf(await handleRuns(ctx)) as { runs: { progress: unknown }[] }
    expect(listed.runs[0].progress).toMatchObject({ state: 'blocked', doing: 'waiting' })
  })

  it('record_verification keeps the auto manifest/diff when the agent reports tests', async () => {
    const lib = library({
      agentRuns: [
        run('r1', {
          status: 'ok',
          verification: {
            commands: [],
            tests: null,
            failures: [],
            diff: { files: 3, insertions: 9, deletions: 2 },
            source: 'run',
            recordedAt: T1,
            manifest: {
              startSha: 'aaa',
              endSha: 'bbb',
              branch: 'main',
              dirtyBefore: false,
              dirtyAfter: true,
              cwd: '/repo',
              env: { node: '22', pi: '1.10.0', app: '0.1.0' },
              dependencyDigest: 'sha256:abc',
              toolCalls: [],
              diff: { files: 3, insertions: 9, deletions: 2 },
              capturedAt: T1,
            },
          },
        }),
      ],
    })
    const { ctx, read } = makeContext(lib, 'record_verification', {
      taskId: 't1',
      tests: { total: 10, passed: 10, failed: 0 },
      commands: [{ command: 'npm test', exitCode: 0 }],
    })
    const payload = textOf(await handleRuns(ctx))
    expect(payload.runId).toBe('r1')
    const updated = read().agentRuns.find((item) => item.id === 'r1')
    expect(updated?.verification?.source).toBe('agent')
    expect(updated?.verification?.tests?.passed).toBe(10)
    expect(updated?.verification?.commands[0].command).toBe('npm test')
    expect(updated?.verification?.diff).toEqual({ files: 3, insertions: 9, deletions: 2 })
    expect(updated?.verification?.manifest?.startSha).toBe('aaa')
  })
})

describe('M3/M9 translations', () => {
  it('defines manifest, progress and in-flight copy in en and zh', () => {
    const keys = [
      'review.source.run',
      'review.manifest.title',
      'review.manifest.badge',
      'review.manifest.captured',
      'review.manifest.range',
      'review.manifest.branch',
      'review.manifest.dirty',
      'review.manifest.dirtyYes',
      'review.manifest.dirtyNo',
      'review.manifest.env',
      'review.manifest.deps',
      'review.manifest.tools',
      'run.progress.state.exploring',
      'run.progress.state.editing',
      'run.progress.state.testing',
      'run.progress.state.blocked',
      'run.progress.state.finishing',
      'run.progress.doing',
      'run.progress.intent',
      'run.progress.risks',
      'run.progress.updated',
      'run.progress.none',
      'decisions.inFlight.title',
      'decisions.inFlight.hint',
      'decisions.inFlight.open',
      'decisions.inFlight.stale',
    ] as const
    for (const lang of ['en', 'zh'] as const) {
      for (const key of keys) expect(messages[lang][key], `${lang} ${key}`).toBeTruthy()
    }
  })
})
