import { describe, expect, it } from 'vitest'
import { gradeTask, latestRunForTask } from '../src/shared/rubric'
import { normalizeLibrary } from '../src/shared/library'
import { entitiesActions, entitiesReducer } from '../src/store/librarySlice'
import type { AgentRun, RunVerification, Task } from '../src/shared/types'

/**
 * Stage 56 — Done 准入判定口径。
 *
 * 钉住四档判定与硬规则：没有证据的运行默认只能退回返工，只有项目策略把
 * verification 设为 optional 时才能由人显式签字放行；reducer 层的门禁与
 * gradeTask 保持一致。
 */

const evidence = (overrides: Partial<RunVerification> = {}): RunVerification => ({
  commands: [{ command: 'npm test', exitCode: 0, summary: 'ok' }],
  tests: { total: 10, passed: 10, failed: 0, summary: '' },
  diff: null,
  source: 'agent',
  recordedAt: '2026-12-14T09:00:00.000Z',
  ...overrides,
})

const makeRun = (overrides: Partial<AgentRun> = {}): AgentRun => ({
  id: 'run_1',
  agentId: 'agent_pi',
  agentName: 'pi',
  modelId: 'local/pi',
  billing: 'free',
  role: 'worker',
  taskType: 'coding',
  taskId: 'task_1',
  projectId: 'proj_1',
  prompt: '推进这张卡片',
  status: 'ok',
  errorCode: null,
  error: '',
  output: '',
  durationMs: 1000,
  verification: evidence(),
  startedAt: '2026-12-14T09:00:00.000Z',
  finishedAt: '2026-12-14T09:00:01.000Z',
  deletedAt: null,
  updatedAt: '2026-12-14T09:00:01.000Z',
  ...overrides,
})

const makeTask = (items: Task['checklist'] = []): Pick<Task, 'checklist'> => ({ checklist: items })

describe('gradeTask — 四档判定', () => {
  it('没有 agent 运行：needs-human，人工签收即可通过', () => {
    const verdict = gradeTask(makeTask(), null)
    expect(verdict.grade).toBe('needs-human')
    expect(verdict.canAccept).toBe(true)
    expect(verdict.issues).toEqual([])
  })

  it('运行还在跑：needs-human 且暂不允许验收', () => {
    const verdict = gradeTask(makeTask(), makeRun({ status: 'running', verification: null }))
    expect(verdict.grade).toBe('needs-human')
    expect(verdict.canAccept).toBe(false)
    expect(verdict.issues).toEqual([{ kind: 'run-running' }])
  })

  it('无证据的 run：needs-rework，挡在待验收', () => {
    const verdict = gradeTask(
      makeTask([{ id: 'c1', title: '测试通过', done: false, required: true }]),
      makeRun({ verification: null }),
    )
    expect(verdict.grade).toBe('needs-rework')
    expect(verdict.canAccept).toBe(false)
    expect(verdict.issues).toEqual([
      { kind: 'missing-evidence' },
      { kind: 'unmet-required', titles: ['测试通过'] },
    ])
  })

  it('项目策略 optional 时，无证据可由人工签字放行', () => {
    const verdict = gradeTask(makeTask(), makeRun({ verification: null }), {
      requireEvidence: false,
    })
    expect(verdict.grade).toBe('needs-human')
    expect(verdict.canAccept).toBe(true)
    expect(verdict.issues).toEqual([])
  })

  it('运行失败 / 被取消：needs-rework', () => {
    const failed = gradeTask(makeTask(), makeRun({ status: 'error' }))
    expect(failed.grade).toBe('needs-rework')
    expect(failed.issues.map((issue) => issue.kind)).toContain('run-failed')
    const canceled = gradeTask(makeTask(), makeRun({ status: 'canceled' }))
    expect(canceled.grade).toBe('needs-rework')
    expect(canceled.issues.map((issue) => issue.kind)).toContain('run-canceled')
  })

  it('证据里有失败命令 / 失败测试：needs-rework 并列出原因', () => {
    const verdict = gradeTask(
      makeTask(),
      makeRun({
        verification: evidence({
          commands: [
            { command: 'npm test', exitCode: 1, summary: 'failed' },
            { command: 'npm run lint', exitCode: 0, summary: 'ok' },
          ],
          tests: { total: 10, passed: 8, failed: 2, summary: '' },
        }),
      }),
    )
    expect(verdict.grade).toBe('needs-rework')
    expect(verdict.canAccept).toBe(false)
    expect(verdict.issues).toEqual([
      { kind: 'failed-commands', commands: ['npm test'] },
      { kind: 'failed-tests', failed: 2 },
    ])
  })

  it('证据通过但有必须项未满足：mostly-complete，可验收且缺口留在卡片上', () => {
    const verdict = gradeTask(
      makeTask([
        { id: 'c1', title: '测试通过', done: true, required: true },
        { id: 'c2', title: '补文档', done: false, required: true },
        { id: 'c3', title: '可选项', done: false },
      ]),
      makeRun(),
    )
    expect(verdict.grade).toBe('mostly-complete')
    expect(verdict.canAccept).toBe(true)
    expect(verdict.issues).toEqual([{ kind: 'unmet-required', titles: ['补文档'] }])
  })

  it('证据通过且必须项全部满足：complete', () => {
    const verdict = gradeTask(
      makeTask([{ id: 'c1', title: '测试通过', done: true, required: true }]),
      makeRun(),
    )
    expect(verdict.grade).toBe('complete')
    expect(verdict.canAccept).toBe(true)
    expect(verdict.issues).toEqual([])
  })
})

describe('latestRunForTask', () => {
  it('按 startedAt 取最新且跳过已删除的 run', () => {
    const runs = [
      makeRun({ id: 'old', startedAt: '2026-12-14T08:00:00.000Z' }),
      makeRun({ id: 'new', startedAt: '2026-12-14T10:00:00.000Z' }),
      makeRun({
        id: 'deleted',
        startedAt: '2026-12-14T11:00:00.000Z',
        deletedAt: '2026-12-14T12:00:00.000Z',
      }),
      makeRun({ id: 'other-task', taskId: 'task_2', startedAt: '2026-12-14T13:00:00.000Z' }),
    ]
    expect(latestRunForTask(runs, 'task_1')?.id).toBe('new')
    expect(latestRunForTask(runs, 'task_missing')).toBeNull()
  })
})

describe('Done 门禁（librarySlice）', () => {
  const library = normalizeLibrary({
    tasks: [
      {
        id: 'task_1',
        title: '验收证据',
        stage: 'doing',
        reviewAt: '2026-12-14T09:00:00.000Z',
        checklist: [{ id: 'c1', title: '测试通过', done: true, required: true }],
      },
    ],
    agentRuns: [makeRun({ id: 'run_no_evidence', verification: null })],
  })

  it('无证据的 run 停在待验收，不进 Done', () => {
    const hydrated = entitiesReducer(undefined, entitiesActions.hydrate(library))
    const next = entitiesReducer(
      hydrated,
      entitiesActions.taskReviewResolved({ id: 'task_1', accept: true }),
    )
    expect(next.tasks.entities.task_1?.stage).toBe('doing')
    expect(next.tasks.entities.task_1?.status).toBe('open')
    expect(next.tasks.entities.task_1?.reviewAt).toBe('2026-12-14T09:00:00.000Z')
  })

  it('项目策略 optional 显式传 requireEvidence:false 才放行', () => {
    const hydrated = entitiesReducer(undefined, entitiesActions.hydrate(library))
    const next = entitiesReducer(
      hydrated,
      entitiesActions.taskReviewResolved({ id: 'task_1', accept: true, requireEvidence: false }),
    )
    expect(next.tasks.entities.task_1?.stage).toBe('done')
    expect(next.tasks.entities.task_1?.status).toBe('completed')
    expect(next.tasks.entities.task_1?.reviewAt).toBeNull()
  })

  it('有证据且通过时正常进 Done', () => {
    const withEvidence = normalizeLibrary({
      tasks: [
        {
          id: 'task_1',
          title: '验收证据',
          stage: 'doing',
          reviewAt: '2026-12-14T09:00:00.000Z',
        },
      ],
      agentRuns: [makeRun({ id: 'run_ok' })],
    })
    const hydrated = entitiesReducer(undefined, entitiesActions.hydrate(withEvidence))
    const next = entitiesReducer(
      hydrated,
      entitiesActions.taskReviewResolved({ id: 'task_1', accept: true }),
    )
    expect(next.tasks.entities.task_1?.stage).toBe('done')
  })
})
