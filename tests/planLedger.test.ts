import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import { buildTaskPlanLedger } from '../src/shared/planLedger'
import { createResolutionRecord } from '../src/shared/resolutions'
import { handleRuns } from '../backend/mcp/tools/runs'
import { ASSISTANT_READ_ONLY_TOOLS } from '../backend/mcp/dispatch'
import { RpcToolError } from '../backend/mcp/types'
import type { Json, McpOptions, McpStore, ToolCallContext } from '../backend/mcp/types'
import type { Library } from '../src/shared/types'

const T1 = '2026-12-19T08:00:00.000Z'
const T2 = '2026-12-19T09:00:00.000Z'
const T3 = '2026-12-19T10:00:00.000Z'

const task = (extra: Record<string, unknown> = {}) => ({
  id: 't1',
  title: 'Task',
  projectId: 'p1',
  status: 'open',
  stage: 'doing',
  createdAt: T1,
  updatedAt: T2,
  ...extra,
})

const run = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  taskId: 't1',
  projectId: 'p1',
  agentName: 'pi',
  modelId: 'pi',
  prompt: 'p',
  status: 'ok',
  output: '',
  durationMs: 10,
  startedAt: T1,
  finishedAt: T2,
  updatedAt: T2,
  ...extra,
})

const verification = (extra: Record<string, unknown> = {}) => ({
  commands: [{ command: 'npm test', exitCode: 0, summary: 'ok' }],
  tests: { total: 10, passed: 10, failed: 0, summary: '' },
  diff: { files: 2, insertions: 5, deletions: 1 },
  source: 'agent',
  recordedAt: T2,
  ...extra,
})

function library(raw: Record<string, unknown> = {}): Library {
  return normalizeLibrary({
    projects: [{ id: 'p1', key: 'p1', title: 'P1', color: '#6d5efc' }],
    ...raw,
  })
}

const textOf = (result: Json | null) => {
  const content = (result as { content: { text: string }[] }).content
  return JSON.parse(content[0].text) as Record<string, unknown>
}

describe('buildTaskPlanLedger', () => {
  it('returns null for a missing task', () => {
    expect(buildTaskPlanLedger(library(), 'missing')).toBeNull()
  })

  it('compares conceptual checklist with executed runs/evidence and interventions', () => {
    const lib = library({
      tasks: [
        task({
          commit: 'abc1234',
          checklist: [
            { id: 'c1', title: 'tests pass', done: true, required: true },
            { id: 'c2', title: 'docs', done: false },
          ],
        }),
      ],
      agentRuns: [run('r1', { status: 'ok', verification: verification() })],
      resolutions: [
        createResolutionRecord({
          id: 'res_int',
          kind: 'human-intervention',
          projectId: 'p1',
          taskId: 't1',
          note: 'tighten scope',
          at: T3,
          intervention: {
            target: 'checklist',
            beforeHash: 'a',
            afterHash: 'b',
            intent: 'tighten scope',
            linkedCommentId: null,
            updatesExecutedPlan: true,
          },
        }),
      ],
    })
    const ledger = buildTaskPlanLedger(lib, 't1')!
    expect(ledger.conceptual).toEqual([
      { id: 'c1', title: 'tests pass', required: true, done: true },
      { id: 'c2', title: 'docs', required: false, done: false },
    ])
    expect(ledger.executed).toMatchObject({
      runs: 1,
      commands: 1,
      failedCommands: 0,
      tests: '10/10',
      diff: '2f +5/-1',
      commits: ['abc1234'],
      resolutions: 1,
      interventions: 1,
    })
    expect(ledger.interventions.map((item) => item.id)).toEqual(['res_int'])
    expect(ledger.divergences).toEqual([])
  })

  it('detects unmet-required, missing-evidence, checklist changes, retries and commit-without-evidence', () => {
    const lib = library({
      tasks: [
        task({
          reviewAt: T2,
          commit: 'abc1234',
          checklist: [{ id: 'c1', title: 'must pass', done: false, required: true }],
        }),
      ],
      agentRuns: [
        run('r1', { status: 'error', startedAt: T1, finishedAt: T2, verification: null }),
        run('r2', {
          status: 'canceled',
          startedAt: T2,
          finishedAt: T3,
          verification: null,
        }),
        run('r3', {
          status: 'ok',
          startedAt: T3,
          finishedAt: T3,
          verification: null,
        }),
      ],
      resolutions: [
        createResolutionRecord({
          id: 'res_prev',
          kind: 'review-return',
          projectId: 'p1',
          taskId: 't1',
          at: T1,
          snapshot: {
            checklistDone: [],
            checklistTotal: 1,
            requiredTotal: 1,
            requiredMet: 0,
            commit: '',
            runId: 'r1',
            evidenceRecordedAt: null,
            testsPassed: null,
            testsTotal: null,
            testsFailed: null,
            diffFiles: null,
            diffInsertions: null,
            diffDeletions: null,
          },
        }),
      ],
    })
    const ledger = buildTaskPlanLedger(lib, 't1')!
    const kinds = ledger.divergences.map((item) => item.kind)
    expect(kinds).toEqual(
      expect.arrayContaining(['unmet-required', 'missing-evidence', 'failed-run-retry', 'commit-without-evidence']),
    )
    expect(ledger.divergences.find((item) => item.kind === 'unmet-required')).toMatchObject({
      id: 'unmet-required',
      resolved: false,
    })
    expect(ledger.divergences.find((item) => item.kind === 'failed-run-retry')?.resolved).toBe(true)
  })

  it('treats divergence-accepted resolution as resolving that divergence', () => {
    const lib = library({
      tasks: [
        task({
          reviewAt: T2,
          checklist: [{ id: 'c1', title: 'must pass', done: false, required: true }],
        }),
      ],
      agentRuns: [run('r1', { status: 'error', verification: null })],
      resolutions: [
        createResolutionRecord({
          id: 'res_accept',
          kind: 'divergence-accepted',
          projectId: 'p1',
          taskId: 't1',
          note: 'unmet-required',
          at: T3,
        }),
      ],
    })
    const ledger = buildTaskPlanLedger(lib, 't1')!
    const unmet = ledger.divergences.find((item) => item.kind === 'unmet-required')
    expect(unmet).toMatchObject({ resolved: true })
    expect(unmet?.resolution?.id).toBe('res_accept')
  })

  it('detects checklist changes using the latest snapshot resolution', () => {
    const lib = library({
      tasks: [
        task({
          checklist: [
            { id: 'c1', title: 'a', done: true },
            { id: 'c2', title: 'b', done: true },
          ],
        }),
      ],
      resolutions: [
        createResolutionRecord({
          id: 'res_snap',
          kind: 'review-return',
          projectId: 'p1',
          taskId: 't1',
          at: T1,
          snapshot: {
            checklistDone: ['c1'],
            checklistTotal: 2,
            requiredTotal: 0,
            requiredMet: 0,
            commit: '',
            runId: null,
            evidenceRecordedAt: null,
            testsPassed: null,
            testsTotal: null,
            testsFailed: null,
            diffFiles: null,
            diffInsertions: null,
            diffDeletions: null,
          },
        }),
      ],
    })
    const ledger = buildTaskPlanLedger(lib, 't1')!
    expect(ledger.divergences.find((item) => item.kind === 'checklist-changed')).toMatchObject({
      detail: '1/2 → 2/2',
      resolved: false,
    })
  })
})

describe('get_plan_ledger MCP', () => {
  it('returns the derived ledger and rejects unknown tasks', async () => {
    const lib = library({
      tasks: [task({ checklist: [{ id: 'c1', title: 'step', done: false }] })],
    })
    let current = lib
    const store: McpStore = {
      read: async () => current,
      write: async (mutate) => {
        current = mutate(current)
        return current
      },
    }
    const options: McpOptions = { store, token: 't', apiToken: 'a', port: 0, version: 'test' }
    const ctx = (taskRef: string): ToolCallContext => ({
      name: 'get_plan_ledger',
      args: { task: taskRef },
      library: current,
      stamp: T3,
      store,
      options,
      log: () => {},
    })
    const payload = textOf(await handleRuns(ctx('t1')))
    expect(payload.ledger).toMatchObject({
      taskId: 't1',
      conceptual: [{ id: 'c1', title: 'step', done: false }],
    })
    await expect(handleRuns(ctx('missing'))).rejects.toBeInstanceOf(RpcToolError)
    await expect(
      handleRuns({ ...ctx(''), args: {} }),
    ).rejects.toBeInstanceOf(RpcToolError)
    expect([...ASSISTANT_READ_ONLY_TOOLS]).toContain('get_plan_ledger')
  })
})
