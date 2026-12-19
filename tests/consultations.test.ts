import { describe, expect, it } from 'vitest'
import { mergeLibraries, normalizeLibrary } from '../src/shared/library'
import {
  answerConsultation,
  createConsultation,
  normalizeConsultation,
} from '../src/shared/consultations'
import {
  collectDecisionItems,
  countDecisionItems,
  decisionChoices,
} from '../src/shared/decisions'
import { applyProjectBoard, projectBoardFrom, serializeProjectBoard, parseProjectBoard } from '../src/shared/projectBoard'
import { entitiesActions, entitiesReducer } from '../src/store/librarySlice'
import { handleConsultations } from '../backend/mcp/tools/consultations'
import { ASSISTANT_READ_ONLY_TOOLS } from '../backend/mcp/dispatch'
import { RpcToolError } from '../backend/mcp/types'
import { messages } from '../src/i18n/translations'
import type { Json, McpOptions, McpStore, ToolCallContext } from '../backend/mcp/types'
import type { Consultation, Library } from '../src/shared/types'

const T1 = '2026-12-19T08:00:00.000Z'
const T2 = '2026-12-19T09:00:00.000Z'
const T3 = '2026-12-19T10:00:00.000Z'

const task = (extra: Record<string, unknown> = {}) => ({
  id: 't1',
  title: 'Task 1',
  projectId: 'p1',
  status: 'open',
  stage: 'doing',
  updatedAt: T1,
  ...extra,
})

function library(raw: Record<string, unknown> = {}): Library {
  return normalizeLibrary({
    projects: [{ id: 'p1', key: 'p1', title: 'P1', color: '#6d5efc' }],
    tasks: [task()],
    ...raw,
  })
}

function consultation(extra: Partial<Consultation> = {}): Consultation {
  const base = createConsultation({
    id: 'consult_1',
    projectId: 'p1',
    taskId: 't1',
    question: 'Which approach?',
    options: [
      { id: 'opt_a', label: 'Option A', tradeoff: 'faster', recommended: true },
      { id: 'opt_b', label: 'Option B', tradeoff: 'safer' },
    ],
    recommendation: 'Prefer A',
    riskNote: 'B needs more time',
    blocking: true,
    evidenceLinks: ['tiny-todo://projects/p1/tasks/t1'],
    at: T1,
  })
  return { ...base, ...extra }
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
  const options: McpOptions = { store, token: 't', apiToken: 'a', port: 0, version: 'test' }
  const ctx: ToolCallContext = {
    name,
    args,
    library: current,
    stamp: T2,
    store,
    options,
    log: () => {},
  }
  return { ctx, read: () => current }
}

describe('consultation helpers', () => {
  it('normalizes, limits options to 4, trims text and keeps only answered answers', () => {
    expect(normalizeConsultation(null).status).toBe('open')
    const created = createConsultation({
      id: 'c1',
      projectId: 'p1',
      question: '  Why?  ',
      options: [
        { label: 'A', tradeoff: 'fast', recommended: true },
        { label: 'B' },
        { label: 'C' },
        { label: 'D' },
        { label: 'ignored' },
        { label: '   ' },
      ],
      recommendation: '  rec ',
      riskNote: ' risk ',
      blocking: true,
      evidenceLinks: [' link1 ', '', 'link1', 'link2', 'link3', 'link4', 'link5', 'link6'],
      at: T1,
    })
    expect(created).toMatchObject({
      id: 'c1',
      projectId: 'p1',
      question: 'Why?',
      recommendation: 'rec',
      riskNote: 'risk',
      blocking: true,
      status: 'open',
      answer: null,
      resolutionId: null,
    })
    expect(created.options).toHaveLength(4)
    expect(created.options[0]).toMatchObject({ label: 'A', tradeoff: 'fast', recommended: true })
    expect(created.evidenceLinks).toEqual(['link1', 'link2', 'link3', 'link4', 'link5'])

    const normalized = normalizeConsultation(
      {
        id: 'c2',
        question: 'Q',
        options: [{ label: 'A' }],
        status: 'answered',
        answer: null,
        createdAt: T1,
      },
      0,
    )
    expect(normalized.status).toBe('open')
    expect(normalized.answer).toBeNull()
    expect(normalized.options[0].id).toBe('opt-1')
  })

  it('answers only an open consultation with a valid option and writes resolution metadata', () => {
    const c = consultation()
    expect(answerConsultation(c, { optionId: 'missing', at: T2 })).toBeNull()
    const answered = answerConsultation(c, {
      optionId: 'opt_b',
      note: '  safer wins ',
      at: T2,
      resolutionId: 'res_1',
    })
    expect(answered).toMatchObject({
      status: 'answered',
      answer: { optionId: 'opt_b', note: 'safer wins', decidedAt: T2 },
      resolutionId: 'res_1',
      updatedAt: T2,
    })
    expect(answerConsultation(answered!, { optionId: 'opt_a', at: T3 })).toBeNull()
  })

  it('defaults old libraries to [] and merges consultations LWW', () => {
    expect(library().consultations).toEqual([])
    const base = library({
      version: 19,
      consultations: [{ ...consultation(), updatedAt: T1 }],
    })
    const incoming = library({
      version: 19,
      consultations: [
        { ...consultation(), question: 'Updated?', updatedAt: T2 },
        { ...consultation({ id: 'consult_2', question: 'Second?' }), updatedAt: T2 },
      ],
    })
    const merged = mergeLibraries(base, incoming)
    expect(merged.consultations.map((item) => `${item.id}:${item.question}`)).toEqual([
      'consult_1:Updated?',
      'consult_2:Second?',
    ])
  })

  it('travels through board.json with projectId remap', () => {
    const source = library({
      version: 19,
      consultations: [
        consultation({ updatedAt: T2 }),
        consultation({ id: 'consult_other', projectId: 'p_other', taskId: null, updatedAt: T2 }),
      ],
    })
    const board = projectBoardFrom(source, 'p1')!
    expect(board.consultations).toHaveLength(1)
    const parsed = parseProjectBoard(JSON.parse(serializeProjectBoard(board)))
    expect(parsed?.consultations[0].id).toBe('consult_1')
    const fresh = normalizeLibrary({
      version: 19,
      projects: [{ id: 'p_new', key: 'p1', title: 'P1', color: '#6d5efc' }],
    })
    const result = applyProjectBoard(fresh, board, 'p_new', { now: T2 })
    expect(result.imported.consultations).toBe(1)
    expect(result.library.consultations[0]).toMatchObject({
      id: 'consult_1',
      projectId: 'p_new',
    })
  })
})

describe('consultations in decisions and reducers', () => {
  it('turns open consultations into consult decision items and counts them', () => {
    const lib = library({
      consultations: [
        consultation(),
        consultation({ id: 'consult_answered', status: 'answered', answer: { optionId: 'opt_a', note: '', decidedAt: T1 } }),
        consultation({ id: 'consult_canceled', status: 'canceled' }),
        consultation({ id: 'consult_deleted', deletedAt: T2 }),
      ],
      agentRuns: [
        {
          id: 'r1',
          taskId: 't1',
          projectId: 'p1',
          status: 'ok',
          startedAt: T1,
          finishedAt: T2,
          verification: {
            commands: [{ command: 'npm test', exitCode: 0, summary: 'ok' }],
            tests: { total: 1, passed: 1, failed: 0, summary: '' },
            diff: null,
            failures: [],
            source: 'agent',
            recordedAt: T2,
          },
        },
      ],
    })
    const items = collectDecisionItems(lib)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      id: 'consult:consult_1',
      kind: 'consult',
      consultationId: 'consult_1',
      title: 'Which approach?',
      priority: 3,
      waitingSince: T1,
      uri: 'tiny-todo://projects/p1/tasks/t1',
    })
    expect(items[0].consultation?.options).toHaveLength(2)
    expect(items[0].evidence?.tests?.passed).toBe(1)
    expect(decisionChoices({ kind: 'consult', canAccept: false })).toEqual([
      { id: 'answer', recommended: true },
    ])
    expect(countDecisionItems([{ kind: 'consult' }, { kind: 'review' }])).toEqual({
      total: 2,
      review: 1,
      runFailed: 0,
      proposalReady: 0,
      consult: 1,
    })
  })

  it('answers through the reducer, sets status + answer and writes consult-answered resolution', () => {
    const hydrated = entitiesReducer(
      undefined,
      entitiesActions.hydrate(
        library({
          proposals: [{ id: 'prop1', projectId: 'p1', title: 'P', goal: 'g', status: 'active', order: 1 }],
          consultations: [consultation({ proposalId: 'prop1' })],
        }),
      ),
    )
    const next = entitiesReducer(
      hydrated,
      entitiesActions.consultationAnswered({
        id: 'consult_1',
        optionId: 'opt_b',
        note: 'safer',
      }),
    )
    const updated = next.consultations.entities.consult_1
    expect(updated).toMatchObject({
      status: 'answered',
      answer: { optionId: 'opt_b', note: 'safer' },
    })
    const resolutions = Object.values(next.resolutions.entities)
    expect(resolutions).toHaveLength(1)
    expect(resolutions[0]).toMatchObject({
      kind: 'consult-answered',
      decision: 'answered',
      taskId: 't1',
      proposalId: 'prop1',
      note: 'Option B — safer',
    })
    expect(updated?.resolutionId).toBe(resolutions[0].id)
    expect(collectDecisionItems(library({ consultations: [updated!] }))).toEqual([])

    const noop = entitiesReducer(
      next,
      entitiesActions.consultationAnswered({ id: 'consult_1', optionId: 'opt_b' }),
    )
    expect(Object.keys(noop.resolutions.entities)).toHaveLength(1)
  })
})

describe('consultation MCP tools', () => {
  it('ask_human derives targets, lists and reads back an answer', async () => {
    const lib = library()
    const ask = makeContext(lib, 'ask_human', {
      taskId: 't1',
      question: 'Which approach?',
      options: [
        { label: 'A', tradeoff: 'fast', recommended: true },
        { label: 'B', tradeoff: 'safe' },
      ],
      recommendation: 'Prefer A',
      riskNote: 'deadline',
      blocking: true,
      evidenceLinks: ['tiny-todo://projects/p1/tasks/t1'],
    })
    const asked = textOf(await handleConsultations(ask.ctx))
    expect(asked.ok).toBe(true)
    const created = asked.consultation as Consultation
    expect(created).toMatchObject({
      projectId: 'p1',
      taskId: 't1',
      status: 'open',
      blocking: true,
      options: [
        { label: 'A', tradeoff: 'fast', recommended: true },
        { label: 'B', tradeoff: 'safe', recommended: false },
      ],
    })

    const listed = textOf(
      await handleConsultations({
        ...makeContext(ask.read(), 'list_consultations', { project: 'p1', status: 'open' }).ctx,
      }),
    ) as { count: number; consultations: Consultation[] }
    expect(listed.count).toBe(1)
    expect(listed.consultations[0].id).toBe(created.id)

    const before = textOf(
      await handleConsultations({
        ...makeContext(ask.read(), 'get_consultation', { id: created.id }).ctx,
      }),
    )
    expect((before.consultation as Consultation).answer).toBeNull()

    const optionId = created.options[0].id
    const answeredCtx = makeContext(ask.read(), 'answer_consultation', {
      id: created.id,
      optionId,
      note: 'go with A',
    })
    const answered = textOf(await handleConsultations(answeredCtx.ctx))
    expect(answered.consultation).toMatchObject({
      status: 'answered',
      answer: { optionId, note: 'go with A' },
    })
    expect(answered.resolution).toMatchObject({
      kind: 'consult-answered',
      decision: 'answered',
      taskId: 't1',
      projectId: 'p1',
      note: 'A — go with A',
    })
    const after = textOf(
      await handleConsultations({
        ...makeContext(answeredCtx.read(), 'get_consultation', { id: created.id }).ctx,
      }),
    )
    expect((after.consultation as Consultation).answer?.optionId).toBe(optionId)

    const again = makeContext(answeredCtx.read(), 'answer_consultation', {
      id: created.id,
      optionId,
    })
    await expect(handleConsultations(again.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const badOption = makeContext(lib, 'answer_consultation', {
      id: created.id,
      optionId: 'nope',
    })
    await expect(handleConsultations(badOption.ctx)).rejects.toBeInstanceOf(RpcToolError)
  })

  it('rejects invalid asks and unknown targets', async () => {
    const lib = library()
    const noQuestion = makeContext(lib, 'ask_human', {
      taskId: 't1',
      question: '  ',
      options: [{ label: 'A' }],
    })
    await expect(handleConsultations(noQuestion.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const noOptions = makeContext(lib, 'ask_human', {
      taskId: 't1',
      question: 'Q',
      options: [],
    })
    await expect(handleConsultations(noOptions.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const tooMany = makeContext(lib, 'ask_human', {
      taskId: 't1',
      question: 'Q',
      options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }, { label: 'D' }, { label: 'E' }],
    })
    await expect(handleConsultations(tooMany.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const blankLabel = makeContext(lib, 'ask_human', {
      taskId: 't1',
      question: 'Q',
      options: [{ label: '  ' }],
    })
    await expect(handleConsultations(blankLabel.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const noTarget = makeContext(lib, 'ask_human', {
      question: 'Q',
      options: [{ label: 'A' }],
    })
    await expect(handleConsultations(noTarget.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const unknownTask = makeContext(lib, 'ask_human', {
      taskId: 'missing',
      question: 'Q',
      options: [{ label: 'A' }],
    })
    await expect(handleConsultations(unknownTask.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const missingGet = makeContext(lib, 'get_consultation', { id: 'missing' })
    await expect(handleConsultations(missingGet.ctx)).rejects.toBeInstanceOf(RpcToolError)
    expect([...ASSISTANT_READ_ONLY_TOOLS]).toEqual(
      expect.arrayContaining(['list_consultations', 'get_consultation']),
    )
  })
})

describe('consultation translations', () => {
  it('defines consultation and resolution keys in en and zh', () => {
    const keys = [
      'decisions.kind.consult',
      'decisions.ask.consult',
      'decisions.answer',
      'decisions.impact.answer',
      'decisions.consult.blocking',
      'decisions.consult.recommendation',
      'decisions.consult.risk',
      'decisions.consult.recommended',
      'decisions.consult.notePlaceholder',
      'decisions.consult.submit',
      'decisions.consult.answered',
      'decisions.consult.evidence',
      'decisions.consult.openTask',
      'decisions.consult.openProposal',
      'resolution.kind.consultAnswered',
      'resolution.consultAnswer',
      'settings.mcpFamily.consultations',
    ] as const
    for (const lang of ['en', 'zh'] as const) {
      for (const key of keys) expect(messages[lang][key], `${lang} ${key}`).toBeTruthy()
    }
  })
})
