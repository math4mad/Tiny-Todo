import { describe, expect, it } from 'vitest'
import {
  appendLessonLines,
  lessonLines,
  rejectionEntries,
  type LessonEntry,
} from '../backend/lessons'
import { normalizeLibrary } from '../src/shared/library'

/**
 * Stage 57 — 失败经验回流。
 *
 * 卡片被退回（reviewAt 有→无且回到 doing）时，生成一行「日期 · 卡片 ·
 * 运行摘要 · 退回原因」，去重后追加到项目的 Stage/Lessons.md。
 */

const makeLibrary = (taskOverrides: Record<string, unknown> = {}, runs: unknown[] = []) =>
  normalizeLibrary({
    projects: [{ id: 'proj_1', title: 'TinyTodo', repo: { kind: 'local', target: '~/tiny' } }],
    tasks: [
      {
        id: 'task_1',
        title: '验收证据',
        projectId: 'proj_1',
        stage: 'doing',
        reviewAt: '2026-12-14T09:00:00.000Z',
        reviewNote: '',
        updatedAt: '2026-12-14T09:00:00.000Z',
      },
    ],
    agentRuns: runs,
    ...taskOverrides,
  })

const rejected = (overrides: Record<string, unknown> = {}, runs: unknown[] = []) =>
  normalizeLibrary({
    projects: [{ id: 'proj_1', title: 'TinyTodo', repo: { kind: 'local', target: '~/tiny' } }],
    tasks: [
      {
        id: 'task_1',
        title: '验收证据',
        projectId: 'proj_1',
        stage: 'doing',
        status: 'open',
        reviewAt: null,
        reviewNote: '缺少测试证据，先补 record_verification',
        updatedAt: '2026-12-14T10:30:00.000Z',
      },
    ],
    agentRuns: runs,
    ...overrides,
  })

describe('rejectionEntries', () => {
  it('reviewAt 从有到无且回到 doing 时记录一条经验', () => {
    const entries = rejectionEntries(makeLibrary(), rejected())
    expect(entries).toHaveLength(1)
    expect(entries[0].projectId).toBe('proj_1')
    expect(entries[0].reason).toContain('缺少测试证据')
    expect(entries[0].at).toBe('2026-12-14T10:30:00.000Z')
  })

  it('普通保存 / 验收通过 / 没有退回原因都不记录', () => {
    // 普通保存：reviewAt 保持不变
    expect(rejectionEntries(makeLibrary(), makeLibrary())).toEqual([])
    // 验收通过：reviewAt 清空但进入 done
    const accepted = normalizeLibrary({
      tasks: [
        {
          id: 'task_1',
          title: '验收证据',
          projectId: 'proj_1',
          stage: 'done',
          status: 'completed',
          reviewAt: null,
          reviewNote: '',
          updatedAt: '2026-12-14T10:30:00.000Z',
        },
      ],
    })
    expect(rejectionEntries(makeLibrary(), accepted)).toEqual([])
    // 空原因不写经验
    const emptyReason = rejected({
      tasks: [
        {
          id: 'task_1',
          title: '验收证据',
          projectId: 'proj_1',
          stage: 'doing',
          reviewAt: null,
          reviewNote: '',
          updatedAt: '2026-12-14T10:30:00.000Z',
        },
      ],
    })
    expect(rejectionEntries(makeLibrary(), emptyReason)).toEqual([])
  })

  it('带上最新运行的失败摘要（取 startedAt 最新且未删除的 run）', () => {
    const runs = [
      {
        id: 'run_1',
        agentId: 'agent_pi',
        agentName: 'pi',
        taskId: 'task_1',
        projectId: 'proj_1',
        status: 'error',
        startedAt: '2026-12-14T09:00:00.000Z',
        finishedAt: '2026-12-14T09:01:00.000Z',
        verification: {
          commands: [
            { command: 'npm test', exitCode: 1, summary: '1 failed' },
            { command: 'npm run lint', exitCode: 0, summary: 'ok' },
          ],
          tests: { total: 10, passed: 8, failed: 2, summary: '' },
          diff: null,
          source: 'agent',
          recordedAt: '2026-12-14T09:01:00.000Z',
        },
      },
      {
        id: 'run_deleted',
        agentId: 'agent_pi',
        agentName: 'pi',
        taskId: 'task_1',
        status: 'ok',
        startedAt: '2026-12-14T12:00:00.000Z',
        deletedAt: '2026-12-14T12:05:00.000Z',
      },
    ]
    const entries = rejectionEntries(makeLibrary(), rejected({}, runs))
    expect(entries[0].runLine).toContain('run error')
    expect(entries[0].runLine).toContain('失败命令 npm test')
    expect(entries[0].runLine).toContain('失败测试 2/10')
  })
})

describe('lessonLines / appendLessonLines', () => {
  const entry: LessonEntry = {
    projectId: 'proj_1',
    taskId: 'task_1',
    title: '验收证据',
    reason: '缺少测试证据',
    runLine: '失败命令 npm test',
    at: '2026-12-14T10:30:00.000Z',
  }

  it('一行包含日期、卡片、运行摘要与退回原因', () => {
    const [line] = lessonLines([entry])
    expect(line).toBe('- 2026-12-14 · 验收证据 · 失败命令 npm test · 退回原因：缺少测试证据')
  })

  it('新文件带标题与说明，之后追加不重复', () => {
    const [line] = lessonLines([entry])
    const first = appendLessonLines('', [line])
    expect(first.appended).toEqual([line])
    expect(first.content).toContain('# Lessons')
    expect(first.content).toContain('Stage')
    expect(first.content).toContain(line)

    const second = appendLessonLines(first.content, [line])
    expect(second.appended).toEqual([])
    expect(second.content).toBe(first.content)

    const nextLine = lessonLines([{ ...entry, at: '2026-12-15T08:00:00.000Z' }])[0]
    const third = appendLessonLines(first.content, [nextLine])
    expect(third.appended).toEqual([nextLine])
    expect(third.content.split('\n').filter((item) => item.startsWith('- '))).toHaveLength(2)
  })
})
