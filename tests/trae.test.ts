import { describe, expect, it } from 'vitest'
import { buildTraePrompt, parseTraeJsonl } from '../backend/trae'
import type { Project, Task } from '../src/shared/types'

const task = {
  title: 'Fix the board bug',
  notes: 'The dialog leaks between tabs.',
  checklist: [
    { id: 'c1', title: 'Write a test', done: true },
    { id: 'c2', title: 'Run the build', done: false },
  ],
} as Task

const project = { id: 'proj_1', key: 'tinytodo', title: 'TinyTodo' } as Project

describe('parseTraeJsonl', () => {
  it('keeps the thread id, agent messages, errors and usage', () => {
    const stdout = [
      '{"type":"thread.started","thread_id":"01a25d55-bf45"}',
      '{"type":"item.completed","item":{"id":"item_0","type":"error","message":"MCP unavailable"}}',
      '{"type":"item.completed","item":{"id":"item_1","type":"reasoning","text":"thinking"}}',
      '{"type":"item.completed","item":{"id":"item_2","type":"agent_message","text":"Done."}}',
      '{"type":"item.completed","item":{"id":"item_3","type":"agent_message","text":"Tests pass."}}',
      '{"type":"turn.completed","usage":{"input_tokens":12,"output_tokens":3}}',
    ].join('\n')

    const summary = parseTraeJsonl(stdout)

    expect(summary.threadId).toBe('01a25d55-bf45')
    expect(summary.messages).toEqual(['Done.', 'Tests pass.'])
    expect(summary.errors).toEqual(['MCP unavailable'])
    expect(summary.usage).toEqual({ inputTokens: 12, outputTokens: 3 })
  })

  it('ignores blank lines and non-JSON noise', () => {
    const summary = parseTraeJsonl('\nnot json\n{"type":"turn.started"}\n')
    expect(summary.threadId).toBeNull()
    expect(summary.messages).toEqual([])
    expect(summary.errors).toEqual([])
    expect(summary.usage).toBeNull()
  })
})

describe('buildTraePrompt', () => {
  it('carries the task, the link, the repo and the guardrails', () => {
    const prompt = buildTraePrompt({
      task,
      project,
      uri: 'tiny-todo://projects/tinytodo/tasks/task_1',
      cwd: '/repo/tinytodo',
    })

    expect(prompt).toContain('任务：Fix the board bug')
    expect(prompt).toContain('链接：tiny-todo://projects/tinytodo/tasks/task_1')
    expect(prompt).toContain('工作目录：/repo/tinytodo')
    expect(prompt).toContain('The dialog leaks between tabs.')
    expect(prompt).toContain('- [x] Write a test')
    expect(prompt).toContain('- [ ] Run the build')
    expect(prompt).toContain('不要执行 git commit / push')
  })

  it('says so when there are no notes or checklist', () => {
    const prompt = buildTraePrompt({
      task: { title: 'Empty', notes: '', checklist: [] } as Task,
      project: null,
      uri: 'tiny-todo://tasks/task_2',
      cwd: '/repo/tinytodo',
    })

    expect(prompt).toContain('（无）')
    expect(prompt).not.toContain('检查项：')
  })
})
