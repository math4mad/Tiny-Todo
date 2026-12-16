import { describe, expect, it } from 'vitest'
import {
  applyMention,
  buildMentionGroups,
  findMentionContext,
  mentionLabel,
  type MentionSources,
} from '../src/lib/mentions'
import { makeMemo, makeProject, makeTask } from '../src/lib/tasks'
import { makeAgentProfile } from './fixtures/agents'

function sources(): MentionSources {
  const project = makeProject({ id: 'proj_alpha', key: 'alpha', title: 'Alpha 项目' })
  const task = makeTask({
    id: 'task_7e4e2f0177b4',
    title: '写完 提及选择器',
    projectId: project.id,
    updatedAt: '2026-12-14T00:00:00.000Z',
  })
  const older = makeTask({
    id: 'task_11112222',
    title: '旧任务',
    updatedAt: '2026-12-01T00:00:00.000Z',
  })
  const deleted = makeTask({
    id: 'task_deadbeef',
    title: '已删除任务',
    deletedAt: '2026-12-13T00:00:00.000Z',
  })
  const memo = makeMemo({
    id: 'memo_ebdd9a941507',
    title: '设计备忘',
    taskId: task.id,
    updatedAt: '2026-12-13T00:00:00.000Z',
  })
  const proposal = {
    id: 'proposal_chat',
    projectId: project.id,
    title: '对话页面增强',
    goal: '引用与工作流',
    status: 'active' as const,
    sourceLinks: [],
    parentProposalId: null,
    order: 0,
    createdAt: '2026-12-15T00:00:00.000Z',
    updatedAt: '2026-12-15T00:00:00.000Z',
    deletedAt: null,
  }
  const agent = makeAgentProfile({
    id: 'agent_seat',
    name: 'Tester',
    role: 'worker',
    updatedAt: '2026-12-12T00:00:00.000Z',
  })
  return {
    tasks: [older, task, deleted],
    proposals: [proposal],
    memos: [memo],
    projects: [project],
    agents: [agent],
  }
}

describe('findMentionContext', () => {
  it('只识别位于开头或非单词字符之后的 @', () => {
    expect(findMentionContext('@', 1)).toEqual({ query: '', start: 0, end: 1 })
    expect(findMentionContext('你好 @任务', 6)).toEqual({ query: '任务', start: 3, end: 6 })
    expect(findMentionContext('hi @al world', 6)).toEqual({ query: 'al', start: 3, end: 6 })
    // emails and word-attached @ must not trigger
    expect(findMentionContext('a@b.com', 7)).toBeNull()
    expect(findMentionContext('hello world', 11)).toBeNull()
  })
})

describe('buildMentionGroups', () => {
  it('空查询时五组齐全，按更新时间倒序并带正确的插入内容', () => {
    const groups = buildMentionGroups(sources(), '')
    expect(groups.map((group) => group.kind)).toEqual(['task', 'proposal', 'memo', 'project', 'agent'])

    const tasks = groups[0].items
    expect(tasks.map((item) => item.key)).toEqual([
      'task:task_7e4e2f0177b4',
      'task:task_11112222',
    ])
    expect(tasks[0].title).toBe('写完 提及选择器')
    expect(tasks[0].subtitle).toBe('Alpha 项目')
    expect(tasks[0].insert).toBe(
      '[写完 提及选择器](tiny-todo://projects/alpha/tasks/task_7e4e2f0177b4)',
    )

    expect(groups[1].items[0].insert).toBe(
      '[对话页面增强](tiny-todo://projects/alpha/proposals/proposal_chat)',
    )
    expect(groups[1].items[0].subtitle).toBe('Alpha 项目')
    expect(groups[2].items[0].insert).toBe(
      '[设计备忘](tiny-todo://memos/memo_ebdd9a941507)',
    )
    expect(groups[3].items[0].insert).toBe('[Alpha 项目](tiny-todo://projects/alpha/tasks)')
    expect(groups[4].items[0].insert).toBe('@Tester')
  })

  it('输入内容同时匹配标题与 ID，且排除已删除条目', () => {
    const byTitle = buildMentionGroups(sources(), '提及')
    expect(byTitle).toHaveLength(1)
    expect(byTitle[0].items.map((item) => item.key)).toEqual(['task:task_7e4e2f0177b4'])

    const byId = buildMentionGroups(sources(), 'task_7e4e')
    expect(byId[0].items.map((item) => item.key)).toEqual(['task:task_7e4e2f0177b4'])

    const byMemoId = buildMentionGroups(sources(), 'memo_ebdd')
    expect(byMemoId.map((group) => group.kind)).toEqual(['memo'])

    expect(buildMentionGroups(sources(), '已删除')).toEqual([])
    expect(buildMentionGroups(sources(), 'proposal_chat').map((group) => group.kind)).toEqual(['proposal'])
    expect(buildMentionGroups(sources(), 'tester').map((group) => group.kind)).toEqual(['agent'])
  })
})

describe('applyMention', () => {
  it('替换 @query 并保留/补上空隙', () => {
    const insert = '[标题](tiny-todo://tasks/task_1234)'

    const atEnd = applyMention('hello @ta', { query: 'ta', start: 6, end: 9 }, insert)
    expect(atEnd).toEqual({ text: `hello ${insert}`, caret: 6 + insert.length })

    const mid = applyMention('hello @ta world', { query: 'ta', start: 6, end: 9 }, insert)
    expect(mid).toEqual({
      text: `hello ${insert} world`,
      caret: 6 + insert.length + 1,
    })

    const glued = applyMention('@ta后缀', { query: 'ta', start: 0, end: 3 }, insert)
    expect(glued).toEqual({ text: `${insert} 后缀`, caret: insert.length + 1 })
  })
})

describe('mentionLabel', () => {
  it('压缩空白并去掉首尾空格', () => {
    expect(mentionLabel('  多行\n  标题  ')).toBe('多行 标题')
  })
})
