import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { alignmentPresence, alignmentReport } from '../src/shared/alignment'
import { alignmentTask, proposalTasks } from '../src/shared/proposals'
import { normalizeLibrary } from '../src/shared/library'
import { handleAlignment, alignmentTools } from '../backend/mcp/tools/alignment'
import { ASSISTANT_READ_ONLY_TOOLS } from '../backend/mcp/dispatch'
import { RpcToolError, type Json, type McpOptions, type McpStore, type ToolCallContext } from '../backend/mcp/types'
import type { Library } from '../src/shared/types'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const T1 = '2026-12-18T01:00:00.000Z'
const TASK_ID = 'task_stage1'
const PROPOSAL_ID = 'proposal_flow'

const GLOSSARY_BODY = `# GLOSSARY · 示例

| 本项目叫法 | 含义 | 明确不用的叫法 |
| --- | --- | --- |
| 对齐产物 | 外部 CLI 写回的决策资产 | 聊天记录 |
| 阶段卡 | 六步法的一张任务卡 | 流程卡 |
`

const ADR_BODY = `# ADR · 示例

## ADR-1 对齐产物是决策资产
- 决策：只写回 GLOSSARY / ADR / Open Questions。
- 备选：保存完整聊天记录。
- 代价：依赖 Agent 按契约写回。
- 状态：accepted

## ADR-2 先走 memo 写回
- **决策**：落在阶段卡 ① 的置顶 memo。
- **被否方案**：新增 schema 字段。
- **代价**：结构化靠命名约定。
`

const ADR_EXTRA_BODY = `# ADR · 补充

## D3 人确认复用 reviewAt
- 决策：Agent 用 review: true 交为待验收。
- 备选：新增审批流。
- 代价：需要人多点一次 Accept。
- 状态：accepted
`

const OPEN_BODY = `# Open Questions · 示例

| # | 问题 | 是否阻塞 ② | 建议处理 |
| --- | --- | --- | --- |
| Q1 | 是否补 checklist 读写？ | 否 | 后续可选 |
| Q2 | 是否做只读视图？ | 否（延后） | 另开卡 |
`

function rawLibrary(overrides: Record<string, unknown> = {}) {
  return {
    projects: [{ id: 'proj_1', key: 'tinytodo', title: 'Tiny-Todo' }],
    proposals: [
      {
        id: PROPOSAL_ID,
        projectId: 'proj_1',
        title: '六步法示例',
        goal: '把对齐产物写回',
        status: 'active',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    tasks: [
      {
        id: TASK_ID,
        title: '① 澄清与决策（/grill-with-docs）',
        projectId: 'proj_1',
        proposalId: PROPOSAL_ID,
        status: 'open',
        stage: 'doing',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
      {
        id: 'task_other',
        title: '别的任务',
        projectId: 'proj_1',
        status: 'open',
        stage: 'todo',
        order: 2,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    memos: [
      memo('memo_g', TASK_ID, 'GLOSSARY · 示例', GLOSSARY_BODY),
      memo('memo_a', TASK_ID, 'ADR · 示例', ADR_BODY),
      memo('memo_a2', TASK_ID, 'ADR · 补充', ADR_EXTRA_BODY),
      memo('memo_q', TASK_ID, 'Open Questions · 示例', OPEN_BODY),
    ],
    ...overrides,
  }
}

function memo(
  id: string,
  taskId: string,
  title: string,
  body: string,
  pinned = true,
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    taskId,
    title,
    body,
    pinned,
    order: 1,
    createdAt: T1,
    updatedAt: T1,
    deletedAt: null,
    ...extra,
  }
}

function libraryOf(overrides: Record<string, unknown> = {}): Library {
  return normalizeLibrary(rawLibrary(overrides))
}

describe('alignmentReport', () => {
  it('parses GLOSSARY, multiple ADR memos and Open Questions into a ready report', () => {
    const library = libraryOf()
    const task = library.tasks.find((item) => item.id === TASK_ID)!
    const report = alignmentReport(task, library.memos)
    expect(report.ready).toBe(true)
    expect(report.missing).toEqual([])
    expect(report.blockingQuestions).toBe(0)
    expect(report.glossary).toHaveLength(2)
    expect(report.glossary[0]).toMatchObject({ term: '对齐产物', meaning: '外部 CLI 写回的决策资产', avoid: '聊天记录' })
    expect(report.decisions.map((item) => item.id)).toEqual(['ADR-1', 'ADR-2', 'D3'])
    expect(report.decisions[1]).toMatchObject({
      id: 'ADR-2',
      decision: '落在阶段卡 ① 的置顶 memo。',
      alternatives: '新增 schema 字段。',
      cost: '结构化靠命名约定。',
      status: 'accepted',
    })
    expect(report.openQuestions).toHaveLength(2)
    expect(report.openQuestions.every((item) => item.blocking === false)).toBe(true)
    expect(report.artifacts.glossary[0].memoId).toBe('memo_g')
    expect(report.artifacts.adr.map((item) => item.memoId)).toEqual(['memo_a', 'memo_a2'])
  })

  it('reports missing artifacts, including unpinned or tombstoned memos', () => {
    const library = libraryOf({
      memos: [
        memo('memo_g', TASK_ID, 'GLOSSARY · 示例', GLOSSARY_BODY, false),
        memo('memo_a', TASK_ID, 'ADR · 示例', ADR_BODY, true, { deletedAt: T1 }),
        memo('memo_q', 'task_other', 'Open Questions · 示例', OPEN_BODY),
      ],
    })
    const task = library.tasks.find((item) => item.id === TASK_ID)!
    const report = alignmentReport(task, library.memos)
    expect(report.ready).toBe(false)
    expect(report.missing).toEqual(['GLOSSARY', 'ADR', 'Open Questions'])
    const presence = alignmentPresence(task, library.memos)
    expect(presence.ready).toBe(false)
    expect(presence.missing).toEqual(['GLOSSARY', 'ADR', 'Open Questions'])
  })

  it('marks a blocking open question as not ready even when all artifacts exist', () => {
    const blocking = OPEN_BODY.replace('| Q1 | 是否补 checklist 读写？ | 否 |', '| Q1 | 是否补 checklist 读写？ | 是 |')
    const library = libraryOf({
      memos: [
        memo('memo_g', TASK_ID, 'GLOSSARY · 示例', GLOSSARY_BODY),
        memo('memo_a', TASK_ID, 'ADR · 示例', ADR_BODY),
        memo('memo_q', TASK_ID, 'Open Questions · 示例', blocking),
      ],
    })
    const task = library.tasks.find((item) => item.id === TASK_ID)!
    const report = alignmentReport(task, library.memos)
    expect(report.ready).toBe(false)
    expect(report.missing).toEqual([])
    expect(report.blockingQuestions).toBe(1)
    expect(report.openQuestions[0].blocking).toBe(true)
  })

  it('accepts bullet-style open questions and flags only blocking ones', () => {
    const library = libraryOf({
      memos: [
        memo('memo_g', TASK_ID, 'GLOSSARY · 示例', GLOSSARY_BODY),
        memo('memo_a', TASK_ID, 'ADR · 示例', ADR_BODY),
        memo('memo_q', TASK_ID, 'Open Questions · 示例', '- Q1 阻塞：需要人确认\n- Q2 不阻塞：后续再说\n'),
      ],
    })
    const task = library.tasks.find((item) => item.id === TASK_ID)!
    const report = alignmentReport(task, library.memos)
    expect(report.ready).toBe(false)
    expect(report.openQuestions).toHaveLength(2)
    expect(report.openQuestions.map((item) => item.blocking)).toEqual([true, false])
  })

  it('skips common GLOSSARY header spellings', () => {
    const header = `| 术语 | 定义 | 不用的叫法 |\n| --- | --- | --- |\n| 阶段卡 | 六步法的一张任务卡 | 流程卡 |\n`
    const library = libraryOf({
      memos: [
        memo('memo_g', TASK_ID, 'GLOSSARY · 示例', header),
        memo('memo_a', TASK_ID, 'ADR · 示例', ADR_BODY),
        memo('memo_q', TASK_ID, 'Open Questions · 示例', OPEN_BODY),
      ],
    })
    const task = library.tasks.find((item) => item.id === TASK_ID)!
    expect(alignmentReport(task, library.memos).glossary).toEqual([
      { term: '阶段卡', meaning: '六步法的一张任务卡', avoid: '流程卡' },
    ])
  })

  it('checks presence from titles and pinned flags without loading memo bodies', () => {
    const library = libraryOf({
      memos: [
        memo('memo_g', TASK_ID, 'GLOSSARY · 示例', '', true, { bodyLoaded: false }),
        memo('memo_a', TASK_ID, 'ADR · 示例', '', true, { bodyLoaded: false }),
        memo('memo_q', TASK_ID, 'Open Questions · 示例', '', true, { bodyLoaded: false }),
      ],
    })
    const task = library.tasks.find((item) => item.id === TASK_ID)!
    expect(alignmentPresence(task, library.memos)).toEqual({
      ready: true,
      missing: [],
      present: { glossary: true, adr: true, openQuestions: true },
    })
    // Bodies are not required for the UI hint, while the full report needs them.
    expect(alignmentReport(task, library.memos).ready).toBe(false)
  })
})

describe('alignmentTask', () => {
  it('finds the stage ① card by skill name or number, like handoffTask', () => {
    const library = normalizeLibrary({
      tasks: [
        { id: 'a', title: '② 写 spec（/to-spec）' },
        { id: 'b', title: '① 澄清与决策（/grill-with-docs）' },
        { id: 'c', title: '① 澄清与决策' },
        { id: 'd', title: '④ 实现（/implement）' },
      ],
    })
    expect(alignmentTask(library.tasks)?.id).toBe('b')
    const numbered = normalizeLibrary({ tasks: [{ id: 'c', title: '① 澄清与决策' }] }).tasks
    expect(alignmentTask(numbered)?.id).toBe('c')
    expect(alignmentTask(library.tasks.filter((task) => task.id === 'd'))).toBeNull()
  })
})

describe('get_alignment (MCP)', () => {
  const makeContext = (library: Library, args: Json) => {
    let writes = 0
    const store: McpStore = {
      read: async () => library,
      write: async (mutate) => {
        writes += 1
        return mutate(library)
      },
    }
    const options: McpOptions = { store, token: 't', apiToken: 'a', port: 0, version: 'test' }
    const ctx: ToolCallContext = {
      name: 'get_alignment',
      args,
      library,
      stamp: T1,
      store,
      options,
      log: () => {},
    }
    return { ctx, writes: () => writes }
  }

  const parsed = (result: unknown) =>
    JSON.parse((result as { content: [{ text: string }] }).content[0].text) as {
      task: { id: string; uri: string }
      ready: boolean
      missing: string[]
      blockingQuestions: number
      artifacts: { glossary: { memoId: string; uri: string }[]; adr: unknown[]; openQuestions: unknown[] }
      glossary: unknown[]
      decisions: { id: string }[]
      openQuestions: unknown[]
    }

  it('resolves a task by id and returns structured artifacts from a read-only call', async () => {
    const call = makeContext(libraryOf(), { task: TASK_ID })
    const result = parsed(await handleAlignment(call.ctx))
    expect(result.ready).toBe(true)
    expect(result.task.id).toBe(TASK_ID)
    expect(result.task.uri).toBe('tiny-todo://projects/tinytodo/tasks/task_stage1')
    expect(result.artifacts.glossary[0].uri).toBe('tiny-todo://memos/memo_g')
    expect(result.decisions.map((item) => item.id)).toEqual(['ADR-1', 'ADR-2', 'D3'])
    expect(call.writes()).toBe(0)
  })

  it('resolves the stage ① card from a proposal reference', async () => {
    const call = makeContext(libraryOf(), { proposal: PROPOSAL_ID })
    const result = parsed(await handleAlignment(call.ctx))
    expect(result.ready).toBe(true)
    expect(result.task.id).toBe(TASK_ID)
  })

  it('throws RpcToolError for missing args, unknown refs or a proposal without stage ①', async () => {
    await expect(handleAlignment(makeContext(libraryOf(), {}).ctx)).rejects.toBeInstanceOf(RpcToolError)
    await expect(
      handleAlignment(makeContext(libraryOf(), { task: 'task_missing' }).ctx),
    ).rejects.toBeInstanceOf(RpcToolError)
    await expect(
      handleAlignment(makeContext(libraryOf(), { proposal: 'missing' }).ctx),
    ).rejects.toBeInstanceOf(RpcToolError)
    const noStage1 = libraryOf({
      tasks: [{ id: 'task_no', title: '别的任务', projectId: 'proj_1', proposalId: PROPOSAL_ID, status: 'open', stage: 'todo', order: 1, createdAt: T1, updatedAt: T1 }],
      memos: [],
    })
    await expect(
      handleAlignment(makeContext(noStage1, { proposal: PROPOSAL_ID }).ctx),
    ).rejects.toBeInstanceOf(RpcToolError)
  })

  it('is advertised, read-only for the assistant and returns null for other tools', async () => {
    expect(alignmentTools.some((tool) => tool.name === 'get_alignment')).toBe(true)
    expect(ASSISTANT_READ_ONLY_TOOLS.has('get_alignment')).toBe(true)
    const call = makeContext(libraryOf(), {})
    await expect(
      handleAlignment({ ...call.ctx, name: 'create_task' }),
    ).resolves.toBeNull()
  })

  it('uses proposalTasks on the live proposal shape', () => {
    const library = libraryOf()
    expect(alignmentTask(proposalTasks(library, PROPOSAL_ID))?.id).toBe(TASK_ID)
    expect(alignmentTask(proposalTasks(library, 'missing'))).toBeNull()
  })
})

describe('alignment write-back contract in docs', () => {
  it('keeps AGENTS.MD, docs/for-agents.md and README aligned with the tool', () => {
    const agents = readFileSync(path.join(ROOT, 'AGENTS.MD'), 'utf8')
    const docs = readFileSync(path.join(ROOT, 'docs/for-agents.md'), 'utf8')
    const readme = readFileSync(path.join(ROOT, 'README.md'), 'utf8')
    for (const text of ['六步法对齐写回契约', 'GLOSSARY · <主题>', 'Open Questions · <主题>', 'get_alignment', 'review: true']) {
      expect(agents, `AGENTS.MD 缺少「${text}」`).toContain(text)
    }
    for (const text of [
      'Six-step alignment write-back contract',
      'create_memo',
      'update_memo',
      'review: true',
      'get_alignment',
      'curl',
      'checklist',
      'GLOSSARY · <topic>',
      'Open Questions · <topic>',
    ]) {
      expect(docs, `docs/for-agents.md 缺少「${text}」`).toContain(text)
    }
    expect(readme).toContain('`get_alignment`')
  })
})
