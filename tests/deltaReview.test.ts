import { describe, expect, it, vi } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import { createResolutionRecord } from '../src/shared/resolutions'
import { buildProposalDelta, buildTaskDelta } from '../src/shared/deltaReview'
import { entitiesActions, entitiesReducer } from '../src/store/librarySlice'
import type { Library } from '../src/shared/types'

const T1 = '2026-12-18T08:00:00.000Z'
const T2 = '2026-12-18T09:00:00.000Z'
const T3 = '2026-12-18T10:00:00.000Z'
const T4 = '2026-12-18T11:00:00.000Z'
const T5 = '2026-12-18T12:00:00.000Z'

const task = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: id,
  projectId: 'p1',
  status: 'open',
  stage: 'doing',
  createdAt: T1,
  updatedAt: T2,
  ...extra,
})

const run = (id: string, taskId: string, extra: Record<string, unknown> = {}) => ({
  id,
  taskId,
  projectId: 'p1',
  agentName: 'pi',
  modelId: 'm',
  prompt: 'p',
  status: 'ok',
  output: '',
  durationMs: 1000,
  startedAt: T1,
  finishedAt: T2,
  updatedAt: T2,
  ...extra,
})

const verification = (extra: Record<string, unknown> = {}) => ({
  commands: [{ command: 'npm test', exitCode: 0, summary: 'ok' }],
  tests: { total: 10, passed: 10, failed: 0, summary: '10 passed' },
  diff: { files: 2, insertions: 12, deletions: 3 },
  source: 'agent',
  recordedAt: T2,
  ...extra,
})

function library(raw: Record<string, unknown>): Library {
  return normalizeLibrary({
    projects: [{ id: 'p1', key: 'p1', title: 'P1', color: '#6d5efc' }],
    ...raw,
  })
}

function rawLibrary(raw: Record<string, unknown>) {
  return {
    projects: [{ id: 'p1', key: 'p1', title: 'P1', color: '#6d5efc' }],
    ...raw,
  }
}

describe('buildTaskDelta', () => {
  it('has no baseline before the first decision', () => {
    const lib = library({ tasks: [task('t1')], agentRuns: [run('r1', 't1')] })
    expect(buildTaskDelta(lib, 't1')).toEqual({
      baselineAt: null,
      source: null,
      changes: [],
    })
    expect(buildTaskDelta(lib, 'missing').changes).toEqual([])
  })

  it('writes a resolution snapshot in the reducer and reports changed facts since it', () => {
    const baseRaw = rawLibrary({
      proposals: [
        { id: 'prop1', projectId: 'p1', title: 'Proposal', goal: 'g', status: 'active', order: 1 },
      ],
      tasks: [
        task('t1', {
          proposalId: 'prop1',
          reviewAt: T2,
          updatedAt: T2,
          commit: 'abc1234',
          checklist: [
            { id: 'c1', title: 'first required', done: true, required: true },
            { id: 'c2', title: 'second', done: false },
          ],
        }),
      ],
      agentRuns: [
        run('r1', 't1', {
          status: 'ok',
          startedAt: T1,
          finishedAt: T2,
          verification: verification({
            tests: { total: 10, passed: 9, failed: 1, summary: '1 failed' },
            diff: { files: 1, insertions: 4, deletions: 1 },
            recordedAt: T2,
          }),
        }),
      ],
    })
    const hydrated = entitiesReducer(undefined, entitiesActions.hydrate(normalizeLibrary(baseRaw)))
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T2))
    let returned
    try {
      returned = entitiesReducer(
        hydrated,
        entitiesActions.taskReviewResolved({ id: 't1', accept: false, reason: 'fix failing test' }),
      )
    } finally {
      vi.useRealTimers()
    }
    const records = Object.values(returned.resolutions.entities)
    expect(records).toHaveLength(1)
    expect(records[0].snapshot).toMatchObject({
      checklistDone: ['c1'],
      checklistTotal: 2,
      requiredTotal: 1,
      requiredMet: 1,
      commit: 'abc1234',
      runId: 'r1',
      testsPassed: 9,
      testsTotal: 10,
      testsFailed: 1,
      diffFiles: 1,
      diffInsertions: 4,
      diffDeletions: 1,
    })

    const next = normalizeLibrary(
      rawLibrary({
        proposals: baseRaw.proposals,
        tasks: [
          task('t1', {
            proposalId: 'prop1',
            reviewAt: T4,
            updatedAt: T4,
            commit: 'def5678',
            checklist: [
              { id: 'c1', title: 'first required', done: true, required: true },
              { id: 'c2', title: 'second', done: true, required: true },
            ],
          }),
        ],
        agentRuns: [
          ...baseRaw.agentRuns,
          run('r2', 't1', {
            status: 'ok',
            startedAt: T3,
            finishedAt: T4,
            updatedAt: T4,
            verification: verification({
              tests: { total: 12, passed: 12, failed: 0, summary: '12 passed' },
              diff: { files: 3, insertions: 10, deletions: 2 },
              recordedAt: T4,
            }),
          }),
        ],
        resolutions: records,
      }),
    )

    const delta = buildTaskDelta(next, 't1')
    expect(delta.baselineAt).toBe(T2)
    expect(delta.source).toBe('resolution')
    const kinds = delta.changes.map((change) => change.kind)
    expect(kinds).toEqual(
      expect.arrayContaining([
        'new-runs',
        'new-evidence',
        'tests-changed',
        'diff-changed',
        'grade-changed',
        'checklist-changed',
        'required-changed',
        'commit-changed',
        'card-edited',
      ]),
    )
    expect(delta.changes.find((change) => change.kind === 'new-runs')).toMatchObject({
      count: 1,
      to: 'ok',
      runId: 'r2',
    })
    expect(delta.changes.find((change) => change.kind === 'tests-changed')).toMatchObject({
      from: '9/10 (1 failed)',
      to: '12/12',
    })
    expect(delta.changes.find((change) => change.kind === 'diff-changed')).toMatchObject({
      from: '1f +4/-1',
      to: '3f +10/-2',
    })
    expect(delta.changes.find((change) => change.kind === 'grade-changed')).toMatchObject({
      from: 'needs-rework',
      to: 'complete',
    })
    expect(delta.changes.find((change) => change.kind === 'checklist-changed')).toMatchObject({
      from: '1/2',
      to: '2/2',
    })
    expect(delta.changes.find((change) => change.kind === 'required-changed')).toMatchObject({
      from: '1/1',
      to: '2/2',
    })
    expect(delta.changes.find((change) => change.kind === 'commit-changed')).toMatchObject({
      to: 'def5678',
    })
  })

  it('supports an explicit baseline without a resolution record', () => {
    const lib = library({
      tasks: [
        task('t1', {
          updatedAt: T5,
          commit: 'fedcba9',
          checklist: [{ id: 'c1', title: 'done', done: true }],
        }),
      ],
      agentRuns: [
        run('r1', 't1', {
          startedAt: '2026-12-18T10:30:00.000Z',
          finishedAt: T4,
          verification: verification({ recordedAt: T4 }),
        }),
      ],
    })
    const delta = buildTaskDelta(lib, 't1', { since: T3 })
    expect(delta.baselineAt).toBe(T3)
    expect(delta.source).toBe('explicit')
    expect(delta.changes.map((change) => change.kind)).toEqual(
      expect.arrayContaining(['new-runs', 'new-evidence', 'commit-changed', 'card-edited']),
    )
    expect(delta.changes.some((change) => change.kind === 'tests-changed')).toBe(false)
  })

  it('still works with old resolutions that have no snapshot', () => {
    const lib = library({
      tasks: [
        task('t1', {
          updatedAt: T4,
          commit: 'newsha',
          checklist: [{ id: 'c1', title: 'done', done: true, required: true }],
        }),
      ],
      agentRuns: [
        run('r1', 't1', { startedAt: T1, finishedAt: T2, verification: null, status: 'error' }),
        run('r2', 't1', {
          startedAt: T3,
          finishedAt: T4,
          verification: verification({ recordedAt: T4 }),
        }),
      ],
      resolutions: [
        createResolutionRecord({
          id: 'res_old',
          kind: 'review-return',
          projectId: 'p1',
          taskId: 't1',
          grade: 'needs-rework',
          evidence: null,
          note: 'old',
          at: T2,
        }),
      ],
    })
    const delta = buildTaskDelta(lib, 't1')
    expect(delta.baselineAt).toBe(T2)
    expect(delta.changes.map((change) => change.kind)).toEqual(
      expect.arrayContaining([
        'new-runs',
        'new-evidence',
        'grade-changed',
        'commit-changed',
        'card-edited',
      ]),
    )
  })

  it('preserves snapshots through normalization and drops invalid shapes', () => {
    const lib = library({
      resolutions: [
        {
          id: 'res1',
          kind: 'review-accept',
          taskId: 't1',
          decidedAt: T2,
          snapshot: {
            checklistDone: ['c1', 3],
            checklistTotal: 2,
            requiredTotal: 1,
            requiredMet: 1,
            commit: 'abc',
            testsPassed: 10,
            testsTotal: 10,
            testsFailed: 0,
            diffFiles: 2,
            diffInsertions: 3,
            diffDeletions: 1,
          },
        },
        { id: 'res2', kind: 'review-return', decidedAt: T2, snapshot: 'bad' },
      ],
      tasks: [task('t1')],
    })
    expect(lib.resolutions.find((record) => record.id === 'res1')?.snapshot).toMatchObject({
      checklistDone: ['c1'],
      checklistTotal: 2,
      commit: 'abc',
      testsPassed: 10,
      diffFiles: 2,
    })
    expect(lib.resolutions.find((record) => record.id === 'res2')?.snapshot).toBeUndefined()
  })
})

describe('buildProposalDelta', () => {
  it('reports cards added, cards completed and child proposals since the last close', () => {
    const lib = library({
      proposals: [
        { id: 'prop1', projectId: 'p1', title: 'Parent', goal: 'g', status: 'active', order: 1 },
        {
          id: 'child1',
          projectId: 'p1',
          title: 'Child',
          goal: 'g',
          status: 'active',
          order: 2,
          parentProposalId: 'prop1',
          createdAt: T3,
        },
      ],
      tasks: [
        task('t1', { proposalId: 'prop1', status: 'completed', stage: 'done', completedAt: T2, createdAt: T1 }),
        task('t2', { proposalId: 'prop1', status: 'completed', stage: 'done', createdAt: T3, completedAt: T4 }),
      ],
      resolutions: [
        createResolutionRecord({
          id: 'close1',
          kind: 'proposal-close',
          projectId: 'p1',
          proposalId: 'prop1',
          note: 'done',
          at: T2,
        }),
      ],
    })
    const delta = buildProposalDelta(lib, 'prop1')
    expect(delta.baselineAt).toBe(T2)
    expect(delta.source).toBe('resolution')
    expect(delta.changes).toEqual([
      { kind: 'proposal-tasks-added', count: 1 },
      { kind: 'proposal-tasks-completed', count: 1 },
      { kind: 'proposal-children-added', count: 1 },
    ])
    expect(buildProposalDelta(lib, 'missing')).toEqual({
      baselineAt: null,
      source: null,
      changes: [],
    })
  })
})
