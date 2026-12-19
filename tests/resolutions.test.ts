import { describe, expect, it } from 'vitest'
import { mergeLibraries, normalizeLibrary } from '../src/shared/library'
import { createResolutionRecord, resolutionsForTask } from '../src/shared/resolutions'
import { applyProjectBoard, projectBoardFrom } from '../src/shared/projectBoard'
import { entitiesActions, entitiesReducer } from '../src/store/librarySlice'
import type { Library } from '../src/shared/types'

const T1 = '2026-12-17T08:00:00.000Z'
const T2 = '2026-12-17T09:00:00.000Z'

const verification = {
  commands: [{ command: 'npm test', exitCode: 0, summary: 'ok' }],
  tests: { total: 10, passed: 10, failed: 0, summary: '10 passed' },
  diff: { files: 2, insertions: 12, deletions: 3 },
  source: 'agent' as const,
  recordedAt: T2,
}

function baseLibrary(raw: Record<string, unknown> = {}): Library {
  return normalizeLibrary({
    projects: [{ id: 'p1', key: 'p1', title: 'P1', color: '#6d5efc' }],
    ...raw,
  })
}

describe('ResolutionRecord normalization & merge', () => {
  it('fills an empty resolutions list for old libraries and keeps records', () => {
    expect(normalizeLibrary({ version: 15 }).resolutions).toEqual([])
    const lib = normalizeLibrary({
      resolutions: [
        {
          id: 'res_1',
          kind: 'review-return',
          projectId: 'p1',
          taskId: 't1',
          runId: 'r1',
          grade: 'needs-rework',
          evidence: verification,
          decision: 'returned',
          note: 'add tests',
          decidedAt: T2,
          updatedAt: T2,
        },
      ],
    })
    expect(lib.resolutions[0]).toMatchObject({
      id: 'res_1',
      kind: 'review-return',
      decision: 'returned',
      note: 'add tests',
      decidedBy: 'human',
      grade: 'needs-rework',
      evidence: verification,
    })
  })

  it('keeps failures in resolution evidence snapshots and defaults old evidence to []', () => {
    const withFailures = {
      ...verification,
      failures: [{ name: 'fails', file: 'a.test.ts', line: 4, message: 'boom' }],
    }
    const lib = baseLibrary({
      resolutions: [
        {
          id: 'res_fail',
          kind: 'review-return',
          projectId: 'p1',
          taskId: 't1',
          runId: 'r1',
          grade: 'needs-rework',
          evidence: withFailures,
          decision: 'returned',
          note: 'fix tests',
          decidedAt: T2,
          updatedAt: T2,
        },
        {
          id: 'res_old',
          kind: 'review-accept',
          projectId: 'p1',
          taskId: 't2',
          runId: 'r2',
          grade: 'complete',
          evidence: verification,
          decision: 'accepted',
          note: '',
          decidedAt: T1,
          updatedAt: T1,
        },
      ],
    })
    expect(lib.resolutions.find((r) => r.id === 'res_fail')?.evidence?.failures).toEqual([
      { name: 'fails', file: 'a.test.ts', line: 4, message: 'boom' },
    ])
    expect(lib.resolutions.find((r) => r.id === 'res_old')?.evidence?.failures).toEqual([])
  })

  it('merges by id with last-write-wins', () => {
    const base = baseLibrary({
      resolutions: [
        createResolutionRecord({ id: 'res_1', kind: 'review-accept', note: 'old', at: T1 }),
      ],
    })
    const incoming = baseLibrary({
      resolutions: [
        createResolutionRecord({ id: 'res_1', kind: 'review-accept', note: 'new', at: T2 }),
        createResolutionRecord({ id: 'res_2', kind: 'review-return', note: 'later', at: T2 }),
      ],
    })
    const merged = mergeLibraries(base, incoming)
    expect(merged.resolutions.map((record) => record.id).sort()).toEqual(['res_1', 'res_2'])
    expect(merged.resolutions.find((record) => record.id === 'res_1')?.note).toBe('new')
  })
})

describe('reducers write resolution records', () => {
  const reviewLibrary = () =>
    baseLibrary({
      tasks: [
        {
          id: 't1',
          title: 'Review me',
          projectId: 'p1',
          status: 'open',
          stage: 'doing',
          reviewAt: T2,
          updatedAt: T2,
        },
      ],
      agentRuns: [
        {
          id: 'r1',
          taskId: 't1',
          projectId: 'p1',
          agentName: 'pi',
          modelId: 'm',
          prompt: 'p',
          status: 'ok',
          output: '',
          durationMs: 10,
          verification,
          startedAt: T1,
          finishedAt: T2,
          updatedAt: T2,
        },
      ],
    })

  it('records an accept with grade and evidence snapshot', () => {
    const hydrated = entitiesReducer(undefined, entitiesActions.hydrate(reviewLibrary()))
    const next = entitiesReducer(
      hydrated,
      entitiesActions.taskReviewResolved({ id: 't1', accept: true }),
    )
    const records = Object.values(next.resolutions.entities)
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({
      kind: 'review-accept',
      decision: 'accepted',
      taskId: 't1',
      projectId: 'p1',
      runId: 'r1',
      grade: 'complete',
      evidence: verification,
    })
    expect(next.tasks.entities.t1?.stage).toBe('done')
  })

  it('records a return with its reason, and records nothing for a blocked accept', () => {
    const noEvidence = baseLibrary({
      tasks: [
        {
          id: 't1',
          title: 'No evidence',
          projectId: 'p1',
          status: 'open',
          stage: 'doing',
          reviewAt: T2,
          updatedAt: T2,
        },
      ],
      agentRuns: [
        {
          id: 'r1',
          taskId: 't1',
          projectId: 'p1',
          agentName: 'pi',
          modelId: 'm',
          prompt: 'p',
          status: 'ok',
          output: '',
          durationMs: 10,
          verification: null,
          startedAt: T1,
          finishedAt: T2,
          updatedAt: T2,
        },
      ],
    })
    const blocked = entitiesReducer(
      entitiesReducer(undefined, entitiesActions.hydrate(noEvidence)),
      entitiesActions.taskReviewResolved({ id: 't1', accept: true }),
    )
    expect(Object.values(blocked.resolutions.entities)).toHaveLength(0)
    expect(blocked.tasks.entities.t1?.reviewAt).toBe(T2)

    const returned = entitiesReducer(
      entitiesReducer(undefined, entitiesActions.hydrate(noEvidence)),
      entitiesActions.taskReviewResolved({ id: 't1', accept: false, reason: 'add tests' }),
    )
    const records = Object.values(returned.resolutions.entities)
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({
      kind: 'review-return',
      decision: 'returned',
      grade: 'needs-rework',
      note: 'add tests',
    })
  })

  it('records a proposal close but not a move to backlog', () => {
    const lib = baseLibrary({
      proposals: [
        { id: 'prop1', projectId: 'p1', title: 'P', goal: 'g', status: 'active', order: 1 },
        { id: 'prop2', projectId: 'p1', title: 'Later', goal: 'g', status: 'active', order: 2 },
      ],
      tasks: [
        {
          id: 't1',
          title: 'Done card',
          projectId: 'p1',
          proposalId: 'prop1',
          status: 'completed',
          stage: 'done',
          completedAt: T2,
        },
      ],
    })
    const hydrated = entitiesReducer(undefined, entitiesActions.hydrate(lib))
    const done = entitiesReducer(
      hydrated,
      entitiesActions.proposalUpdated({ id: 'prop1', patch: { status: 'done' } }),
    )
    const records = Object.values(done.resolutions.entities)
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({
      kind: 'proposal-close',
      decision: 'closed',
      proposalId: 'prop1',
      projectId: 'p1',
      note: 'done',
    })

    const parked = entitiesReducer(
      done,
      entitiesActions.proposalUpdated({ id: 'prop2', patch: { status: 'backlog' } }),
    )
    expect(Object.values(parked.resolutions.entities)).toHaveLength(1)
  })

  it('orders a task timeline from oldest to newest', () => {
    const records = [
      createResolutionRecord({ id: 'res_b', kind: 'review-return', taskId: 't1', at: T2 }),
      createResolutionRecord({ id: 'res_a', kind: 'review-accept', taskId: 't1', at: T1 }),
      createResolutionRecord({ id: 'res_c', kind: 'review-accept', taskId: 't2', at: T1 }),
    ]
    expect(resolutionsForTask(records, 't1').map((record) => record.id)).toEqual(['res_a', 'res_b'])
  })
})

describe('resolution records travel with board.json', () => {
  it('exports project resolutions, remaps projectId on import and stays idempotent', () => {
    const source = baseLibrary({
      tasks: [
        {
          id: 't1',
          title: 'Done',
          projectId: 'p1',
          status: 'completed',
          stage: 'done',
          completedAt: T2,
        },
      ],
      resolutions: [
        createResolutionRecord({
          id: 'res_1',
          kind: 'review-accept',
          projectId: 'p1',
          taskId: 't1',
          grade: 'complete',
          evidence: verification,
          at: T2,
        }),
      ],
    })
    const board = projectBoardFrom(source, 'p1')!
    expect(board.resolutions).toHaveLength(1)
    expect(board.resolutions[0].projectId).toBe('p1')

    const fresh = baseLibrary({ projects: [{ id: 'p_new', key: 'p1', title: 'P1', color: '#6d5efc' }] })
    const result = applyProjectBoard(fresh, board, 'p_new', { now: T2 })
    expect(result.imported.resolutions).toBe(1)
    expect(result.library.resolutions[0]).toMatchObject({
      id: 'res_1',
      projectId: 'p_new',
      taskId: 't1',
      grade: 'complete',
    })
    const again = applyProjectBoard(result.library, board, 'p_new', { now: T2 })
    expect(again.library.resolutions).toHaveLength(1)
  })
})
