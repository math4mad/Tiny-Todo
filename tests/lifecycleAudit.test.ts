import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import { LIBRARY_VERSION } from '../src/shared/types'
import { diffLifecycle } from '../backend/audit'

/**
 * Stage 55 — 卡片生命周期审计。
 *
 * 事件全部从 library diff 推断，所以测试只关心「前后两份库」：
 * 创建 / 派单 / 运行 / 证据 / 提审 / 验收 / 驳回 / 重开都要出现，
 * 而 notes、memo、prompt、output、驳回原因、命令输出这些正文一个都不能进。
 */

const AT = '2026-12-15T06:00:00.000Z'

function rawTask(overrides: Record<string, unknown> = {}) {
  return {
    id: 'task_1',
    title: '生命周期审计',
    notes: 'SECRET NOTES BODY',
    status: 'open',
    stage: 'doing',
    reviewAt: null,
    reviewNote: '',
    checklist: [],
    ...overrides,
  }
}

function rawRun(overrides: Record<string, unknown> = {}) {
  return {
    id: 'run_1',
    agentId: 'agent_pi',
    agentName: 'pi',
    modelId: 'local/pi',
    billing: 'free',
    role: 'worker',
    taskType: 'coding',
    taskId: 'task_1',
    projectId: 'proj_1',
    prompt: 'SECRET PROMPT',
    status: 'running',
    errorCode: null,
    error: 'SECRET ERROR',
    output: 'SECRET OUTPUT',
    durationMs: 0,
    verification: null,
    startedAt: AT,
    finishedAt: null,
    deletedAt: null,
    updatedAt: AT,
    ...overrides,
  }
}

function library(tasks: unknown[], agentRuns: unknown[] = []) {
  return normalizeLibrary({
    version: LIBRARY_VERSION,
    projects: [{ id: 'proj_1', title: 'Tiny-Todo' }],
    tasks,
    memos: [{ id: 'memo_1', taskId: 'task_1', title: 'Memo', body: 'SECRET MEMO BODY' }],
    agentRuns,
  })
}

describe('lifecycle audit', () => {
  it('records task creation with title only', () => {
    const before = library([])
    const after = library([rawTask()])

    const events = diffLifecycle(before, after, 'ui')

    expect(events).toEqual([
      { action: 'task.create', source: 'ui', target: 'task_1', detail: '生命周期审计', result: 'ok' },
    ])
    expect(JSON.stringify(events)).not.toContain('SECRET')
  })

  it('records dispatch → run → verification with metadata only', () => {
    const before = library([rawTask()], [rawRun()])
    const after = library(
      [rawTask()],
      [
        rawRun({
          status: 'ok',
          durationMs: 12_000,
          finishedAt: '2026-12-15T06:00:12.000Z',
          verification: {
            commands: [
              { command: 'npm test -- SECRET ARG', exitCode: 0, summary: 'SECRET CMD SUMMARY' },
              { command: 'npx tsc -b', exitCode: 1, summary: 'SECRET TSC SUMMARY' },
            ],
            tests: { total: 12, passed: 12, failed: 0, summary: 'SECRET TEST SUMMARY' },
            diff: { files: 3, insertions: 20, deletions: 5 },
            source: 'agent',
            recordedAt: '2026-12-15T06:00:11.000Z',
          },
        }),
      ],
    )

    const events = diffLifecycle(before, after, 'mcp')
    expect(events.map((event) => [event.action, event.target, event.result])).toEqual([
      ['task.run', 'task_1', 'ok'],
      ['task.verify', 'task_1', 'failed'],
    ])
    expect(events[0].detail).toBe('pi · ok · 12s')
    expect(events[1].detail).toContain('commands 2 (1 failed)')
    expect(events[1].detail).toContain('tests 12/12')
    expect(events[1].detail).toContain('diff 3f +20/-5')
    expect(events[1].detail).toContain('agent')
    expect(events[0].source).toBe('mcp')
    expect(JSON.stringify(events)).not.toContain('SECRET')
  })

  it('records a new run as dispatch and a failed run as failed', () => {
    const before = library([rawTask()], [])
    const after = library([rawTask()], [rawRun({ status: 'error', durationMs: 3_000 })])

    const events = diffLifecycle(before, after, 'ui')

    expect(events.map((event) => [event.action, event.detail, event.result])).toEqual([
      ['task.dispatch', 'pi', 'ok'],
      ['task.run', 'pi · error · 3s', 'failed'],
    ])
  })

  it('records hand-in, accept, reject and reopen', () => {
    const reviewTask = rawTask({ reviewAt: AT, checklist: [{ id: 'c1', title: '测试通过', done: true, required: true }] })
    const submitted = diffLifecycle(library([rawTask()]), library([reviewTask]), 'ui')
    expect(submitted.map((event) => [event.action, event.result])).toEqual([['task.submit', 'ok']])

    const accepted = diffLifecycle(
      library([reviewTask]),
      library([rawTask({ status: 'completed', stage: 'done', reviewAt: null })]),
      'ui',
    )
    expect(accepted.map((event) => [event.action, event.result])).toEqual([['task.accept', 'ok']])

    const rejected = diffLifecycle(
      library([reviewTask]),
      library([rawTask({ reviewAt: null, reviewNote: 'SECRET REASON' })]),
      'ui',
    )
    expect(rejected.map((event) => [event.action, event.result])).toEqual([['task.reject', 'failed']])
    expect(JSON.stringify(rejected)).not.toContain('SECRET')

    const reopened = diffLifecycle(
      library([rawTask({ status: 'completed', stage: 'done' })]),
      library([rawTask({ status: 'open', stage: 'doing' })]),
      'ui',
    )
    expect(reopened.map((event) => [event.action, event.result])).toEqual([['task.reopen', 'ok']])
  })

  it('records restore without mixing deleted rows into lifecycle events', () => {
    const deleted = rawTask({ deletedAt: AT })
    const restored = diffLifecycle(library([deleted]), library([rawTask()]), 'ui')
    expect(restored.map((event) => event.action)).toEqual(['task.restore'])

    const removed = diffLifecycle(library([rawTask()]), library([deleted]), 'ui')
    expect(removed.filter((event) => event.action.startsWith('task.'))).toEqual([])
  })

  it('does not leak notes/memo bodies for any inferred event', () => {
    const before = library([rawTask()], [rawRun()])
    const after = library(
      [
        rawTask({
          status: 'completed',
          stage: 'done',
          reviewAt: null,
        }),
      ],
      [
        rawRun({
          status: 'ok',
          durationMs: 1_000,
          verification: {
            commands: [{ command: 'SECRET COMMAND', exitCode: 0, summary: 'SECRET SUMMARY' }],
            tests: { total: 1, passed: 1, failed: 0, summary: 'SECRET TEST' },
            diff: { files: 1, insertions: 1, deletions: 0 },
            source: 'agent',
            recordedAt: AT,
          },
        }),
      ],
    )
    const serialized = JSON.stringify(diffLifecycle(before, after, 'peer'))
    expect(serialized).not.toContain('SECRET')
  })
})
