import { describe, expect, it } from 'vitest'
import {
  buildDispatchPrompt,
  clipText,
  DISPATCH_NOTE_LIMIT,
  DISPATCH_PROMPT_LIMIT,
  rulesExcerpt,
} from '../src/shared/dispatch'

/**
 * Stage 57 — 按卡片生成派单 prompt。
 *
 * 目标 + 验收标准 + 项目规则 + 上次退回原因；替换固定四步话术；长度受控，
 * 不把整个库或整篇 notes 倾倒进去。
 */

const task = {
  title: '补上验收证据面板',
  notes: '把 run 的命令、测试和 diff 显示在待验收卡片顶部。',
  checklist: [
    { id: 'c1', title: '测试通过', done: false, required: true },
    { id: 'c2', title: '文档更新', done: true },
  ],
  reviewNote: '上次少了 record_verification 回写，测试结果没有证据。',
}

describe('buildDispatchPrompt', () => {
  it('包含目标、验收标准、项目规则、上次退回原因与交付要求', () => {
    const prompt = buildDispatchPrompt({
      uri: 'tiny-todo://projects/tinytodo/tasks/task_1',
      task,
      rules: '## 项目约定\n- 所有改动先跑 npm test。',
    })
    expect(prompt).toContain('推进这张卡片：tiny-todo://projects/tinytodo/tasks/task_1')
    expect(prompt).toContain('## 目标')
    expect(prompt).toContain('补上验收证据面板')
    expect(prompt).toContain('把 run 的命令、测试和 diff 显示在待验收卡片顶部。')
    expect(prompt).toContain('## 验收标准')
    expect(prompt).toContain('- [ ] 测试通过（必须）')
    expect(prompt).toContain('- [x] 文档更新')
    expect(prompt).toContain('## 项目规则')
    expect(prompt).toContain('所有改动先跑 npm test。')
    expect(prompt).toContain('## 上次退回原因')
    expect(prompt).toContain('上次少了 record_verification 回写')
    expect(prompt).toContain('record_verification')
  })

  it('没有退回原因时不出现该小节；没有规则时给出默认指引', () => {
    const prompt = buildDispatchPrompt({
      uri: 'tiny-todo://projects/tinytodo/tasks/task_2',
      task: { ...task, reviewNote: '' },
    })
    expect(prompt).not.toContain('## 上次退回原因')
    expect(prompt).toContain('AGENTS.MD')
    expect(prompt).toContain('Stage/init.md')
  })

  it('自定义 prompt 作为开场，但卡片上下文仍在', () => {
    const prompt = buildDispatchPrompt({
      uri: 'tiny-todo://projects/tinytodo/tasks/task_1',
      task,
      rules: '规则',
      customPrompt: '先读 RFC，再动手。',
    })
    expect(prompt.startsWith('先读 RFC，再动手。')).toBe(true)
    expect(prompt).toContain('## 验收标准')
    expect(prompt).toContain('## 上次退回原因')
  })

  it('keeps a 1200-char reviewNote and mentions failures in the delivery requirements', () => {
    expect(DISPATCH_NOTE_LIMIT).toBe(1200)
    const note = 'failed test detail '.repeat(60).trim().slice(0, 1200)
    const prompt = buildDispatchPrompt({
      uri: 'tiny-todo://projects/tinytodo/tasks/task_1',
      task: { ...task, notes: '', reviewNote: note },
    })
    expect(prompt).toContain('## 上次退回原因')
    expect(prompt).toContain(note)
    expect(prompt).toContain('failures')
    expect(prompt.length).toBeLessThanOrEqual(DISPATCH_PROMPT_LIMIT)
  })

  it('clips an overlong reviewNote at 1200 and still caps the whole prompt', () => {
    const prompt = buildDispatchPrompt({
      uri: 'tiny-todo://projects/tinytodo/tasks/task_1',
      task: { ...task, notes: '', reviewNote: 'n'.repeat(2000) },
    })
    expect(prompt).toContain(`${'n'.repeat(1199)}…`)
    expect(prompt).not.toContain('n'.repeat(1201))
    expect(prompt.length).toBeLessThanOrEqual(DISPATCH_PROMPT_LIMIT)
  })

  it('长度受控：超长 notes / 规则 / 清单被截断，总长度不超过上限', () => {
    const prompt = buildDispatchPrompt({
      uri: 'tiny-todo://projects/tinytodo/tasks/task_1',
      task: {
        title: '超长卡片'.repeat(40),
        notes: '备注正文'.repeat(2000),
        checklist: Array.from({ length: 40 }, (_, index) => ({
          id: `c${index}`,
          title: `必须项 ${index} ${'很长的验收标准'.repeat(20)}`,
          done: false,
          required: true,
        })),
        reviewNote: '退回原因'.repeat(500),
      },
      rules: '项目规则'.repeat(2000),
      customPrompt: '自定义话术'.repeat(500),
    })
    expect(prompt.length).toBeLessThanOrEqual(DISPATCH_PROMPT_LIMIT)
    expect(prompt).toContain('## 目标')
    expect(prompt).toContain('## 验收标准')
    expect(prompt).toContain('## 项目规则')
    expect(prompt).toContain('## 上次退回原因')
  })
})

describe('clipText / rulesExcerpt', () => {
  it('空白归一与省略号截断', () => {
    expect(clipText('  hello\r\nworld  ', 40)).toBe('hello\nworld')
    expect(clipText('abcdefghij', 5)).toBe('abcd…')
    expect(rulesExcerpt(null)).toBe('')
    expect(rulesExcerpt('规则'.repeat(1000)).length).toBeLessThanOrEqual(1001)
  })
})
