import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import { createResolutionRecord } from '../src/shared/resolutions'
import { buildProposalPack, buildTaskPack } from '../src/shared/readiness'
import { messages } from '../src/i18n/translations'
import type { Library } from '../src/shared/types'

const T1 = '2026-12-18T08:00:00.000Z'
const T2 = '2026-12-18T09:00:00.000Z'
const T3 = '2026-12-18T10:00:00.000Z'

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
  durationMs: 1200,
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

describe('buildTaskPack', () => {
  it('returns null for a missing or deleted task', () => {
    const lib = library({ tasks: [task('t1', { deletedAt: T2 })] })
    expect(buildTaskPack(lib, 'missing')).toBeNull()
    expect(buildTaskPack(lib, 't1')).toBeNull()
  })

  it('builds a decision-ready pack with evidence, provenance and links without memo bodies', () => {
    const lib = library({
      proposals: [
        { id: 'prop1', projectId: 'p1', title: 'Proposal', goal: 'g', status: 'active', order: 1 },
      ],
      tasks: [
        task('t1', {
          title: 'Ship it',
          reviewAt: T2,
          priority: 2,
          deadline: '2026-12-20',
          reviewNote: 'needs tests',
          commit: 'abc1234',
          machine: 'mac-mini',
          model: 'pi-model',
          proposalId: 'prop1',
          checklist: [{ id: 'c1', title: 'must pass', done: true, required: true }],
        }),
      ],
      agentRuns: [run('r1', 't1', { verification: verification() })],
      memos: [
        {
          id: 'm1',
          taskId: 't1',
          title: 'Notes',
          body: 'SECRET BODY should not enter the pack',
          pinned: true,
          order: 0,
          updatedAt: T2,
        },
      ],
      resolutions: [
        createResolutionRecord({
          id: 'res1',
          kind: 'review-return',
          projectId: 'p1',
          taskId: 't1',
          grade: 'needs-rework',
          evidence: verification(),
          note: 'needs tests',
          at: T3,
        }),
      ],
    })

    const pack = buildTaskPack(lib, 't1')
    expect(pack).toMatchObject({
      kind: 'task',
      taskId: 't1',
      projectId: 'p1',
      proposalId: 'prop1',
      title: 'Ship it',
      uri: 'tiny-todo://projects/p1/tasks/t1',
      waitingSince: T2,
      priority: 2,
      deadline: '2026-12-20',
      reviewNote: 'needs tests',
      requireEvidence: true,
      decisionKind: 'review',
      grade: 'complete',
      canAccept: true,
      unmetRequired: 0,
    })
    expect(pack?.choices.find((choice) => choice.id === 'accept')?.recommended).toBe(true)
    expect(pack?.evidenceSummary).toEqual({
      commands: 1,
      failedCommands: 0,
      tests: '10/10',
      diff: '2f +12/-3',
    })
    expect(pack?.provenance).toMatchObject({
      runId: 'r1',
      runStatus: 'ok',
      durationMs: 1200,
      commit: 'abc1234',
      machine: 'mac-mini',
      model: 'pi-model',
      evidenceSource: 'agent',
      recordedAt: T2,
    })
    expect(pack?.lastResolution?.id).toBe('res1')
    expect(pack?.memos).toEqual([{ id: 'm1', title: 'Notes', uri: 'tiny-todo://memos/m1' }])
    expect(JSON.stringify(pack)).not.toContain('SECRET BODY')
    expect(pack?.links).toMatchObject({
      taskUri: 'tiny-todo://projects/p1/tasks/t1',
      proposalUri: 'tiny-todo://projects/p1/proposals/prop1',
      diffCommit: 'abc1234',
    })
    expect(pack?.delta.baselineAt).toBe(T3)
    expect(pack?.delta.source).toBe('resolution')
  })

  it('blocks acceptance when evidence is missing unless the project policy is optional', () => {
    const lib = library({
      tasks: [
        task('t1', {
          reviewAt: T2,
          checklist: [{ id: 'c1', title: 'must pass', done: false, required: true }],
        }),
      ],
      agentRuns: [run('r1', 't1', { status: 'ok', verification: null })],
    })
    const strict = buildTaskPack(lib, 't1')
    expect(strict).toMatchObject({
      grade: 'needs-rework',
      canAccept: false,
      requireEvidence: true,
      evidence: null,
      unmetRequired: 1,
    })
    expect(strict?.choices.find((choice) => choice.id === 'accept')?.recommended).toBe(false)

    const optional = buildTaskPack(lib, 't1', { requireEvidence: false })
    expect(optional).toMatchObject({
      grade: 'needs-human',
      canAccept: true,
      requireEvidence: false,
      unmetRequired: 1,
    })
    expect(optional?.choices.find((choice) => choice.id === 'accept')?.recommended).toBe(true)
  })

  it('classifies a failed latest run as a run-failed decision item', () => {
    const lib = library({
      tasks: [task('t1', { title: 'Failed card' })],
      agentRuns: [
        run('r1', 't1', {
          status: 'error',
          error: 'boom',
          finishedAt: T3,
          verification: null,
        }),
      ],
    })
    const pack = buildTaskPack(lib, 't1')
    expect(pack).toMatchObject({
      decisionKind: 'run-failed',
      waitingSince: T3,
      canAccept: false,
      grade: 'needs-rework',
    })
    expect(pack?.choices).toEqual([{ id: 'open', recommended: true }])
  })
})

describe('buildProposalPack', () => {
  it('aggregates attached cards, evidence and links for a ready proposal', () => {
    const lib = library({
      proposals: [
        { id: 'prop1', projectId: 'p1', title: 'Ready proposal', goal: 'ship it', status: 'active', order: 1 },
      ],
      tasks: [
        task('t1', {
          proposalId: 'prop1',
          title: 'Done one',
          status: 'completed',
          stage: 'done',
          completedAt: T2,
        }),
        task('t2', {
          proposalId: 'prop1',
          title: 'Done two',
          status: 'completed',
          stage: 'done',
          completedAt: T3,
        }),
      ],
      agentRuns: [run('r1', 't1', { verification: verification() })],
      resolutions: [
        createResolutionRecord({
          id: 'res_close',
          kind: 'proposal-close',
          projectId: 'p1',
          proposalId: 'prop1',
          note: 'done',
          at: T3,
        }),
      ],
    })
    const pack = buildProposalPack(lib, 'prop1')
    expect(pack).toMatchObject({
      kind: 'proposal',
      proposalId: 'prop1',
      projectId: 'p1',
      title: 'Ready proposal',
      goal: 'ship it',
      uri: 'tiny-todo://projects/p1/proposals/prop1',
      readyToClose: true,
      waitingSince: T3,
      needsReview: 0,
      failedRuns: 0,
      unmetRequired: 0,
    })
    expect(pack?.progress).toMatchObject({ total: 2, done: 2, percent: 100 })
    expect(pack?.packs.map((child) => child.taskId)).toEqual(['t1', 't2'])
    expect(pack?.packs[0].evidenceSummary.tests).toBe('10/10')
    expect(pack?.lastResolution?.id).toBe('res_close')
    expect(pack?.links.tasks.map((entry) => entry.uri)).toEqual([
      'tiny-todo://projects/p1/tasks/t1',
      'tiny-todo://projects/p1/tasks/t2',
    ])
    expect(buildProposalPack(lib, 'missing')).toBeNull()
  })

  it('counts cards waiting for review / failed runs and applies the per-task evidence policy', () => {
    const lib = library({
      proposals: [
        { id: 'prop1', projectId: 'p1', title: 'Mixed', goal: 'g', status: 'active', order: 1 },
      ],
      tasks: [
        task('t1', { proposalId: 'prop1', title: 'Review me', reviewAt: T2 }),
        task('t2', { proposalId: 'prop1', title: 'Failed me' }),
      ],
      agentRuns: [
        run('r1', 't1', { verification: null }),
        run('r2', 't2', { status: 'error', verification: null }),
      ],
    })
    const pack = buildProposalPack(lib, 'prop1', {
      requireEvidenceFor: () => false,
    })
    expect(pack?.needsReview).toBe(1)
    expect(pack?.failedRuns).toBe(1)
    expect(pack?.packs.find((child) => child.taskId === 't1')?.requireEvidence).toBe(false)
  })
})

describe('readiness & delta i18n keys', () => {
  it('defines every new key in both en and zh', () => {
    const keys = [
      'readiness.title',
      'readiness.open',
      'readiness.close',
      'readiness.decision',
      'readiness.decision.review',
      'readiness.decision.runFailed',
      'readiness.decision.none',
      'readiness.risk',
      'readiness.priority',
      'readiness.waiting',
      'readiness.unmet',
      'readiness.evidence',
      'readiness.provenance',
      'readiness.run',
      'readiness.recorded',
      'readiness.commit',
      'readiness.machine',
      'readiness.model',
      'readiness.link.proposal',
      'readiness.link.diff',
      'readiness.link.memo',
      'readiness.lastDecision',
      'readiness.noLastDecision',
      'readiness.delta',
      'readiness.delta.empty',
      'readiness.proposal.cards',
      'readiness.proposal.noCards',
      'readiness.proposal.reviewCount',
      'readiness.proposal.failedCount',
      'readiness.proposal.open',
      'delta.badge',
      'delta.since',
      'delta.change.newRuns',
      'delta.change.newEvidence',
      'delta.change.testsChanged',
      'delta.change.diffChanged',
      'delta.change.gradeChanged',
      'delta.change.checklistChanged',
      'delta.change.requiredChanged',
      'delta.change.commitChanged',
      'delta.change.cardEdited',
      'delta.change.proposalTasksAdded',
      'delta.change.proposalTasksCompleted',
      'delta.change.proposalChildrenAdded',
      'delta.change.unknown',
    ] as const
    for (const lang of ['en', 'zh'] as const) {
      for (const key of keys) {
        expect(messages[lang][key], `${lang} ${key}`).toBeTruthy()
      }
    }
  })
})
