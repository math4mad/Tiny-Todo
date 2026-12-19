import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import { buildDispatchPrompt, DISPATCH_PROMPT_LIMIT } from '../src/shared/dispatch'
import {
  hashIntervention,
  interventionTarget,
  interventionValue,
} from '../src/shared/intervention'
import { createResolutionRecord } from '../src/shared/resolutions'
import { entitiesActions, entitiesReducer } from '../src/store/librarySlice'
import { messages } from '../src/i18n/translations'
import type { Library } from '../src/shared/types'

const T1 = '2026-12-19T08:00:00.000Z'
const T2 = '2026-12-19T09:00:00.000Z'

const taskFixture = {
  id: 't1',
  title: 'Card',
  notes: 'original notes',
  projectId: 'p1',
  status: 'open',
  stage: 'doing',
  commit: 'abc1234',
  checklist: [
    { id: 'c1', title: 'step 1', done: false, required: true },
    { id: 'c2', title: 'step 2', done: false },
  ],
  updatedAt: T1,
}

function library(raw: Record<string, unknown> = {}): Library {
  return normalizeLibrary({
    projects: [{ id: 'p1', key: 'p1', title: 'P1', color: '#6d5efc' }],
    tasks: [taskFixture],
    ...raw,
  })
}

describe('intervention helpers', () => {
  it('maps changed fields to a target and hashes before/after values stably', () => {
    const task = library().tasks[0]
    expect(interventionTarget({ notes: 'n' })).toBe('notes')
    expect(interventionTarget({ checklist: [] })).toBe('checklist')
    expect(interventionTarget({ title: 't' })).toBe('title')
    expect(interventionTarget({ commit: 'abc' })).toBe('commit')
    expect(interventionTarget({ pinned: true })).toBeNull()
    expect(interventionValue(task, 'checklist')).toHaveLength(2)
    expect(hashIntervention('a')).toBe(hashIntervention('a'))
    expect(hashIntervention('a')).not.toBe(hashIntervention('b'))
  })

  it('records human intervention and accepted divergence as resolution records', () => {
    const hydrated = entitiesReducer(
      undefined,
      entitiesActions.hydrate(library({ proposals: [{ id: 'prop1', projectId: 'p1', title: 'P', goal: 'g', status: 'active', order: 1 }] })),
    )
    const afterIntervention = entitiesReducer(
      hydrated,
      entitiesActions.humanInterventionRecorded({
        taskId: 't1',
        projectId: 'p1',
        proposalId: 'prop1',
        intervention: {
          target: 'notes',
          beforeHash: '111',
          afterHash: '222',
          intent: 'clarify scope',
          linkedCommentId: null,
          updatesExecutedPlan: true,
        },
      }),
    )
    const records = Object.values(afterIntervention.resolutions.entities)
    expect(records[0]).toMatchObject({
      kind: 'human-intervention',
      taskId: 't1',
      proposalId: 'prop1',
      note: 'clarify scope',
      intervention: {
        target: 'notes',
        beforeHash: '111',
        afterHash: '222',
        intent: 'clarify scope',
        updatesExecutedPlan: true,
      },
    })

    const afterAccept = entitiesReducer(
      afterIntervention,
      entitiesActions.divergenceAccepted({
        taskId: 't1',
        divergenceId: 'unmet-required',
        projectId: 'p1',
        proposalId: 'prop1',
      }),
    )
    const accepted = Object.values(afterAccept.resolutions.entities).find(
      (record) => record.kind === 'divergence-accepted',
    )
    expect(accepted).toMatchObject({
      taskId: 't1',
      note: 'unmet-required',
      decision: 'accepted',
    })
  })

  it('normalizes new resolution kinds/interventions and snapshots old libraries', () => {
    const lib = library({
      resolutions: [
        createResolutionRecord({
          id: 'res1',
          kind: 'human-intervention',
          taskId: 't1',
          note: 'why',
          at: T1,
          intervention: {
            target: 'checklist',
            beforeHash: 'a',
            afterHash: 'b',
            intent: 'why',
            linkedCommentId: 'comment_1',
            updatesExecutedPlan: true,
          },
        }),
        createResolutionRecord({
          id: 'res2',
          kind: 'divergence-accepted',
          taskId: 't1',
          note: 'missing-evidence',
          at: T2,
        }),
        { id: 'res3', kind: 'nonsense', taskId: 't1', decidedAt: T1 },
      ],
    })
    expect(lib.resolutions.find((item) => item.id === 'res1')).toMatchObject({
      kind: 'human-intervention',
      intervention: {
        target: 'checklist',
        linkedCommentId: 'comment_1',
        updatesExecutedPlan: true,
      },
    })
    expect(lib.resolutions.find((item) => item.id === 'res2')).toMatchObject({
      kind: 'divergence-accepted',
      decision: 'accepted',
      note: 'missing-evidence',
    })
    expect(lib.resolutions.find((item) => item.id === 'res3')?.kind).toBe('review-accept')
    expect(library().reviewComments).toEqual([])
  })

  it('includes human intervention summaries in the dispatch prompt within the length cap', () => {
    const prompt = buildDispatchPrompt({
      uri: 'tiny-todo://projects/p1/tasks/t1',
      task: { ...taskFixture, reviewNote: '' },
      interventions: ['notes: clarify scope', 'checklist: split step 2'],
    })
    expect(prompt).toContain('## 人工介入记录')
    expect(prompt).toContain('notes: clarify scope')
    expect(prompt).toContain('checklist: split step 2')

    const huge = buildDispatchPrompt({
      uri: 'tiny-todo://projects/p1/tasks/t1',
      task: { ...taskFixture, notes: 'n'.repeat(5000) },
      interventions: Array.from({ length: 20 }, (_, index) => `line ${index} ${'x'.repeat(500)}`),
    })
    expect(huge.length).toBeLessThanOrEqual(DISPATCH_PROMPT_LIMIT)
  })
})

describe('intervention translations', () => {
  it('defines intervention, plan ledger and comment keys in en and zh', () => {
    const keys = [
      'intervention.prompt',
      'intervention.placeholder',
      'intervention.save',
      'intervention.skip',
      'intervention.target.title',
      'intervention.target.notes',
      'intervention.target.checklist',
      'intervention.target.commit',
      'plan.ledger.title',
      'plan.ledger.accept',
      'plan.ledger.requestExplanation',
      'plan.ledger.explanationAdded',
      'review.comments.title',
      'review.comments.add',
      'review.comments.resolve',
      'review.comments.status.open',
      'review.comments.status.resolved',
      'review.comments.anchorKind.checklist-item',
      'resolution.kind.divergenceAccepted',
      'resolution.kind.humanIntervention',
    ] as const
    for (const lang of ['en', 'zh'] as const) {
      for (const key of keys) expect(messages[lang][key], `${lang} ${key}`).toBeTruthy()
    }
  })
})
