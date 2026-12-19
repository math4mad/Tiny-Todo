import { describe, expect, it } from 'vitest'
import { normalizeLibrary, normalizeRunVerification } from '../src/shared/library'
import { reviewPromptBlock, splitAcceptance } from '../src/shared/review'
import type { Json, McpOptions, McpStore, ToolCallContext } from '../backend/mcp/types'
import { RpcToolError } from '../backend/mcp/types'
import { handleRuns } from '../backend/mcp/tools/runs'
import { LIBRARY_VERSION, hasRunEvidence, type Library } from '../src/shared/types'

/**
 * Stage 53 — 证据与验收标准。
 *
 * 这里钉住三件事：旧库升级后不误判（没有 required 就是建议标准）、证据只收
 * 元数据（命令压成一行、计数不为负）、`record_verification` 一定落在
 * 该卡片最近的一次运行上。
 */

const rawRun = (id: string, startedAt: string) => ({
  id,
  agentId: 'agent_pi',
  agentName: 'pi',
  modelId: 'local/pi',
  taskId: 'task_1',
  projectId: 'proj_1',
  prompt: '推进这张卡片',
  status: 'ok',
  errorCode: null,
  error: '',
  output: '做完了',
  durationMs: 1200,
  verification: null,
  startedAt,
  finishedAt: startedAt,
  deletedAt: null,
  updatedAt: startedAt,
})

const makeLibrary = (): Library =>
  normalizeLibrary({
    tasks: [
      {
        id: 'task_1',
        title: '验收证据',
        stage: 'doing',
        reviewAt: '2026-12-14T09:00:00.000Z',
        reviewNote: '测试没有跑',
        checklist: [
          { id: 'c1', title: 'npm test 通过', done: false, required: true },
          { id: 'c2', title: '补一段文档', done: false },
        ],
      },
    ],
    agentRuns: [
      rawRun('run_old', '2026-12-14T08:00:00.000Z'),
      rawRun('run_new', '2026-12-14T09:30:00.000Z'),
    ],
  })

const textOf = (result: Json | null) => {
  const content = (result as { content: { text: string }[] }).content
  return JSON.parse(content[0].text) as Record<string, unknown>
}

describe('acceptance criteria on the card', () => {
  it('reads required / suggested without inventing musts for old cards', () => {
    const task = makeLibrary().tasks[0]
    expect(task.checklist[0].required).toBe(true)
    expect(task.checklist[1].required).toBeUndefined()
    expect(task.reviewNote).toBe('测试没有跑')

    const legacy = normalizeLibrary({
      tasks: [{ id: 't', title: 'old', checklist: [{ id: 'c', title: 'x', done: false }] }],
    }).tasks[0]
    expect(legacy.checklist[0].required).toBeUndefined()
    expect(legacy.reviewNote).toBe('')
  })

  it('counts only required criteria as blocking', () => {
    const split = splitAcceptance(makeLibrary().tasks[0].checklist)
    expect(split.required.map((item) => item.id)).toEqual(['c1'])
    expect(split.suggested.map((item) => item.id)).toEqual(['c2'])
    expect(split.metRequired).toBe(0)
    expect(split.unmetRequired).toBe(1)
  })

  it('hands criteria and the last rejection to the next dispatch prompt', () => {
    const block = reviewPromptBlock(makeLibrary().tasks[0])
    expect(block).toContain('npm test 通过')
    expect(block).toContain('补一段文档')
    expect(block).toContain('上次退回原因：测试没有跑')
    expect(block).toContain('record_verification')
  })

  it('stays empty when there is nothing to hand over', () => {
    expect(reviewPromptBlock({ checklist: [], reviewNote: '' })).toBe('')
  })
})

describe('run verification normalization', () => {
  it('keeps metadata only and clamps counts', () => {
    const verification = normalizeRunVerification({
      commands: [
        { command: 'npm   test\n--silent', exitCode: 0, summary: '12 passed' },
        { command: '   ', exitCode: 1 },
      ],
      tests: { total: 12, passed: 12, failed: -1, summary: 'ok' },
      diff: { files: 3, insertions: 42, deletions: -7 },
      source: 'agent',
      recordedAt: '2026-12-14T09:40:00.000Z',
    })
    expect(verification?.commands).toHaveLength(1)
    expect(verification?.commands[0].command).toBe('npm test --silent')
    expect(verification?.tests?.failed).toBeNull()
    expect(verification?.diff).toEqual({ files: 3, insertions: 42, deletions: 0 })
    expect(verification?.source).toBe('agent')
  })

  it('returns null for a run without evidence', () => {
    expect(normalizeRunVerification(null)).toBeNull()
    expect(makeLibrary().agentRuns[0].verification).toBeNull()
  })

  it('normalizes failures metadata: trims, clamps, drops invalid and caps at 10 (no stack/log)', () => {
    const raw = Array.from({ length: 12 }, (_, index) => ({
      name: `  test ${index}  `,
      file: `  tests/demo.test.ts  `,
      line: index === 0 ? 42 : index === 1 ? -3 : 1.8,
      message: `  expected ${index}\n to equal  ${'x'.repeat(260)}  `,
      stack: 'should never be stored',
    }))
    const verification = normalizeRunVerification({
      commands: [],
      tests: null,
      diff: null,
      failures: [
        null,
        { name: '   ' },
        ...raw,
      ],
      source: 'agent',
      recordedAt: '2026-12-19T01:00:00.000Z',
    })
    expect(verification?.failures).toHaveLength(10)
    expect(verification?.failures[0]).toMatchObject({
      name: 'test 0',
      file: 'tests/demo.test.ts',
      line: 42,
    })
    expect(verification?.failures[0].message.startsWith('expected 0 to equal')).toBe(true)
    expect(verification?.failures[0].message.length).toBe(200)
    expect(verification?.failures[0]).not.toHaveProperty('stack')
    expect(verification?.failures[1].line).toBeNull()
    expect(verification?.failures[2].line).toBe(1)
    expect(normalizeRunVerification({ commands: [], tests: null, diff: null })?.failures).toEqual([])
    expect(LIBRARY_VERSION).toBe(17)
  })

  it('counts failures-only evidence as evidence and defaults old libraries to version 17 / failures []', () => {
    const lib = normalizeLibrary({
      version: 16,
      agentRuns: [
        {
          ...rawRun('run_fail', '2026-12-19T01:00:00.000Z'),
          verification: {
            commands: [],
            tests: null,
            diff: null,
            failures: [{ name: 'fails', file: 'a.test.ts', line: 2, message: 'boom' }],
            source: 'agent',
            recordedAt: '2026-12-19T01:00:00.000Z',
          },
        },
      ],
    })
    expect(lib.version).toBe(17)
    expect(hasRunEvidence(lib.agentRuns[0])).toBe(true)
    expect(lib.agentRuns[0].verification?.failures).toHaveLength(1)
    expect(normalizeRunVerification({ commands: [], tests: { total: 1, passed: 1, failed: 0 }, diff: null })?.failures).toEqual([])
  })
})

describe('record_verification', () => {
  const makeContext = (library: Library, args: Json) => {
    let current = library
    const store: McpStore = {
      read: async () => current,
      write: async (mutate) => {
        current = mutate(current)
        return current
      },
    }
    const options: McpOptions = { store, token: 't', apiToken: 'a', port: 0, version: 'test' }
    const ctx: ToolCallContext = {
      name: 'record_verification',
      args,
      library: current,
      stamp: '2026-12-14T10:00:00.000Z',
      store,
      options,
      log: () => {},
    }
    return { ctx, read: () => current }
  }

  it('attaches evidence to the card’s latest run', async () => {
    const { ctx, read } = makeContext(makeLibrary(), {
      taskId: 'task_1',
      commands: [{ command: 'npx tsc -b', exitCode: 0 }],
      tests: { total: 12, passed: 12, failed: 0 },
      diff: { files: 2, insertions: 18, deletions: 4 },
    })
    const payload = textOf(await handleRuns(ctx))
    expect(payload.runId).toBe('run_new')

    const runs = read().agentRuns
    const updated = runs.find((run) => run.id === 'run_new')
    const untouched = runs.find((run) => run.id === 'run_old')
    expect(updated?.verification?.commands[0].command).toBe('npx tsc -b')
    expect(updated?.verification?.tests?.passed).toBe(12)
    expect(updated?.verification?.source).toBe('agent')
    expect(updated?.verification?.recordedAt).toBe('2026-12-14T10:00:00.000Z')
    expect(untouched?.verification).toBeNull()
  })

  it('accepts failures metadata alone (or with commands/tests) and returns normalized failures', async () => {
    const { ctx, read } = makeContext(makeLibrary(), {
      taskId: 'task_1',
      failures: [
        {
          name: 'renders review failure',
          file: 'tests/reviewElse.test.ts',
          line: 18,
          message: 'expected true to be false',
          stack: 'not stored',
        },
        { name: '  ' },
      ],
    })
    const payload = textOf(await handleRuns(ctx))
    expect((payload.verification as { failures: unknown[] }).failures).toEqual([
      {
        name: 'renders review failure',
        file: 'tests/reviewElse.test.ts',
        line: 18,
        message: 'expected true to be false',
      },
    ])
    const updated = read().agentRuns.find((run) => run.id === 'run_new')
    expect(updated?.verification?.failures).toEqual([
      {
        name: 'renders review failure',
        file: 'tests/reviewElse.test.ts',
        line: 18,
        message: 'expected true to be false',
      },
    ])
    expect(updated?.verification?.failures[0]).not.toHaveProperty('stack')
  })

  it('refuses an empty claim and an unknown card', async () => {
    const empty = makeContext(makeLibrary(), { taskId: 'task_1', commands: [] })
    await expect(handleRuns(empty.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const emptyFailures = makeContext(makeLibrary(), { taskId: 'task_1', failures: [{ name: ' ' }] })
    await expect(handleRuns(emptyFailures.ctx)).rejects.toBeInstanceOf(RpcToolError)

    const missing = makeContext(makeLibrary(), { taskId: 'task_nope', diff: { files: 1 } })
    await expect(handleRuns(missing.ctx)).rejects.toBeInstanceOf(RpcToolError)
  })
})
