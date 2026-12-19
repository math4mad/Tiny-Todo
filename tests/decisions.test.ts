import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  collectDecisionItems,
  countDecisionItems,
  decisionChoices,
  evidenceCounts,
} from '../src/shared/decisions'
import { messages } from '../src/i18n/translations'
import type { Library } from '../src/shared/types'

const T1 = '2026-12-17T08:00:00.000Z'
const T2 = '2026-12-17T09:00:00.000Z'

const task = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: id,
  projectId: 'p1',
  status: 'open',
  stage: 'doing',
  reviewAt: null,
  createdAt: T1,
  updatedAt: T1,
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
  durationMs: 10,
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

describe('collectDecisionItems — review', () => {
  it('turns a handed-in card into a review item with its evidence summary', () => {
    const lib = library({
      tasks: [task('t1', { title: 'Ship it', reviewAt: T2, priority: 2 })],
      agentRuns: [run('r1', 't1', { verification: verification() })],
    })
    const items = collectDecisionItems(lib)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      id: 'review:t1',
      kind: 'review',
      taskId: 't1',
      title: 'Ship it',
      grade: 'complete',
      canAccept: true,
      requireEvidence: true,
      priority: 2,
      waitingSince: T2,
      runId: 'r1',
      uri: 'tiny-todo://projects/p1/tasks/t1',
    })
    expect(items[0].evidence?.tests).toMatchObject({ passed: 10, total: 10 })
  })

  it('blocks accept when evidence is missing, unless the project policy is optional', () => {
    const lib = library({
      tasks: [
        task('t1', {
          reviewAt: T2,
          checklist: [{ id: 'c1', title: 'must pass', done: false, required: true }],
        }),
      ],
      agentRuns: [run('r1', 't1', { status: 'ok', verification: null })],
    })
    const strict = collectDecisionItems(lib)
    expect(strict[0]).toMatchObject({
      grade: 'needs-rework',
      canAccept: false,
      requireEvidence: true,
      evidence: null,
      unmetRequired: 1,
    })
    const optional = collectDecisionItems(lib, { requireEvidenceFor: () => false })
    expect(optional[0]).toMatchObject({
      grade: 'needs-human',
      canAccept: true,
      requireEvidence: false,
      evidence: null,
      unmetRequired: 1,
    })
  })

  it('does not duplicate a handed-in card whose latest run failed', () => {
    const lib = library({
      tasks: [task('t1', { reviewAt: T2 })],
      agentRuns: [run('r1', 't1', { status: 'error', error: 'boom' })],
    })
    const items = collectDecisionItems(lib)
    expect(items.map((item) => item.id)).toEqual(['review:t1'])
    expect(items[0].grade).toBe('needs-rework')
  })
})

describe('collectDecisionItems — failed runs', () => {
  it('adds a doing card whose latest run failed or was canceled', () => {
    const lib = library({
      tasks: [
        task('t1', { title: 'Failed card' }),
        task('t2', { title: 'Canceled card' }),
        task('t3', { title: 'Running card' }),
        task('t4', { title: 'Todo card', stage: 'todo' }),
      ],
      agentRuns: [
        run('r1-old', 't1', { status: 'ok', startedAt: '2026-12-16T08:00:00.000Z' }),
        run('r1-new', 't1', { status: 'error', error: 'boom', startedAt: T2 }),
        run('r2', 't2', { status: 'canceled', startedAt: T2 }),
        run('r3', 't3', { status: 'running', startedAt: T2, finishedAt: null }),
        run('r4', 't4', { status: 'error', startedAt: T2 }),
      ],
    })
    const items = collectDecisionItems(lib)
    expect(items.map((item) => [item.id, item.kind, item.runId])).toEqual([
      ['run-failed:t1', 'run-failed', 'r1-new'],
      ['run-failed:t2', 'run-failed', 'r2'],
    ])
    expect(items[0].canAccept).toBe(false)
    expect(items[0].waitingSince).toBe(T2)
  })
})

describe('collectDecisionItems — proposals', () => {
  it('adds an active proposal whose cards are all done, but never a backlog one', () => {
    const lib = library({
      proposals: [
        { id: 'prop1', projectId: 'p1', title: 'Ready', goal: 'g', status: 'active', order: 1 },
        { id: 'prop2', projectId: 'p1', title: 'Later', goal: 'g', status: 'backlog', order: 2 },
        { id: 'prop3', projectId: 'p1', title: 'Open', goal: 'g', status: 'active', order: 3 },
      ],
      tasks: [
        task('t1', { proposalId: 'prop1', status: 'completed', stage: 'done', completedAt: T2 }),
        task('t2', { proposalId: 'prop2', status: 'completed', stage: 'done', completedAt: T2 }),
        task('t3', { proposalId: 'prop3', status: 'open', stage: 'doing' }),
      ],
    })
    const items = collectDecisionItems(lib)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      id: 'proposal-ready:prop1',
      kind: 'proposal-ready',
      proposalId: 'prop1',
      title: 'Ready',
      waitingSince: T2,
      uri: 'tiny-todo://projects/p1/proposals/prop1',
    })
  })
})

describe('collectDecisionItems — ordering & evidence', () => {
  it('sorts urgent reviews, failed runs, ordinary reviews, then ready proposals', () => {
    const lib = library({
      proposals: [
        { id: 'prop1', projectId: 'p1', title: 'Ready', goal: 'g', status: 'active', order: 1 },
      ],
      tasks: [
        task('review-ok', { reviewAt: T1, priority: 3 }),
        task('review-bad', { reviewAt: T2 }),
        task('failed', { title: 'failed' }),
        task('done-for-prop', {
          proposalId: 'prop1',
          status: 'completed',
          stage: 'done',
          completedAt: T2,
        }),
      ],
      agentRuns: [
        run('r1', 'review-ok', { verification: verification() }),
        run('r2', 'review-bad', { verification: null }),
        run('r3', 'failed', { status: 'error' }),
      ],
    })
    expect(collectDecisionItems(lib).map((item) => item.id)).toEqual([
      'review:review-bad',
      'run-failed:failed',
      'review:review-ok',
      'proposal-ready:prop1',
    ])
  })

  it('summarises evidence without copying command output', () => {
    expect(evidenceCounts(null)).toEqual({ commands: 0, failedCommands: 0, tests: null, diff: null })
    expect(
      evidenceCounts({
        commands: [
          { command: 'npm test', exitCode: 0, summary: '' },
          { command: 'npm run lint', exitCode: 1, summary: '' },
        ],
        tests: { total: 10, passed: 9, failed: 1, summary: '' },
        diff: { files: 3, insertions: 20, deletions: 5 },
        source: 'agent',
        recordedAt: T2,
      }),
    ).toEqual({ commands: 2, failedCommands: 1, tests: '9/10', diff: '3f +20/-5' })
  })
})

describe('structured decision choices', () => {
  it('marks accept as recommended only when the hand-in can be accepted', () => {
    expect(decisionChoices({ kind: 'review', canAccept: true })).toEqual([
      { id: 'accept', recommended: true },
      { id: 'review', recommended: false },
    ])
    expect(decisionChoices({ kind: 'review', canAccept: false })).toEqual([
      { id: 'accept', recommended: false },
      { id: 'review', recommended: true },
    ])
  })

  it('recommends the single open action for failed runs and ready proposals', () => {
    expect(decisionChoices({ kind: 'run-failed', canAccept: false })).toEqual([
      { id: 'open', recommended: true },
    ])
    expect(decisionChoices({ kind: 'proposal-ready', canAccept: false })).toEqual([
      { id: 'open-proposal', recommended: true },
    ])
  })

  it('counts decision items by kind without touching their shape', () => {
    expect(countDecisionItems([])).toEqual({
      total: 0,
      review: 0,
      runFailed: 0,
      proposalReady: 0,
      consult: 0,
    })
    expect(
      countDecisionItems([
        { kind: 'review' },
        { kind: 'review' },
        { kind: 'run-failed' },
        { kind: 'proposal-ready' },
      ]),
    ).toEqual({ total: 4, review: 2, runFailed: 1, proposalReady: 1, consult: 0 })
  })

  it('adds non-empty recommended and impact labels in en and zh', () => {
    const keys = [
      'decisions.recommended',
      'decisions.impact.accept',
      'decisions.impact.review',
      'decisions.impact.open',
      'decisions.impact.openProposal',
    ] as const
    for (const lang of ['en', 'zh'] as const) {
      for (const key of keys) {
        expect(messages[lang][key], `${lang} ${key}`).toBeTruthy()
      }
    }
    expect(messages.en['decisions.recommended']).toBe('Recommended')
    expect(messages.zh['decisions.recommended']).toBe('推荐')
    expect(messages.en['decisions.impact.accept']).toBe(
      'Moves the card to Done and records the decision.',
    )
    expect(messages.zh['decisions.impact.accept']).toBe('将卡片移入 Done 并写入决议记录。')
    expect(messages.en['decisions.impact.review']).toBe(
      'Opens the card so you can review it or send it back with a reason.',
    )
    expect(messages.zh['decisions.impact.review']).toBe('打开卡片查看或填写原因退回。')
    expect(messages.en['decisions.impact.open']).toBe(
      'Opens the card to retry, send it back or split it.',
    )
    expect(messages.zh['decisions.impact.open']).toBe('打开卡片以重试、退回或拆小。')
    expect(messages.en['decisions.impact.openProposal']).toBe(
      'Opens the proposal to close it or keep it active.',
    )
    expect(messages.zh['decisions.impact.openProposal']).toBe('打开提案以收尾或继续保留。')
  })
})
