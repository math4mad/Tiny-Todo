import { describe, expect, it } from 'vitest'
import { markdown } from '../src/lib/markdown'
import { buildEntityResolver } from '../src/lib/entityRefs'
import type { Memo, Project, Task } from '../src/shared/types'

const TASK_ID = 'task_7e4e2f0177b4'
const MEMO_ID = 'memo_ebdd9a941507'

function resolver() {
  const tasks = [
    { id: TASK_ID, title: '嵌套渲染收尾 · 子 Proposal 归属文案', status: 'open', stage: 'doing' },
    { id: 'task_0000aaaa', title: '已完成的卡', status: 'completed', stage: 'done' },
    { id: 'task_0000bbbb', title: '待办中的卡', status: 'open', stage: 'todo' },
  ] as unknown as Task[]
  const memos = [{ id: MEMO_ID, title: 'Retro · 嵌套渲染契约收口', deletedAt: null }] as unknown as Memo[]
  const projects = [{ id: 'p1', key: 'tinytodo', title: 'Tiny-Todo', deletedAt: null }] as unknown as Project[]
  return buildEntityResolver({ tasks, memos, projects })
}

describe('markdown: links', () => {
  it('turns markdown todo links into anchors', () => {
    const html = markdown.render('[另一张卡](tiny-todo://projects/tinytodo/tasks/task_1)')
    expect(html).toContain('<a href="tiny-todo://projects/tinytodo/tasks/task_1"')
  })

  it('linkifies bare todo URIs pasted as plain text', () => {
    const html = markdown.render('见 tiny-todo://projects/tinytodo/tasks/task_1 这条')
    expect(html).toContain('<a href="tiny-todo://projects/tinytodo/tasks/task_1"')
  })

  it('linkifies bare entity IDs, and code spans leave them alone', () => {
    const html = markdown.render(`看 ${TASK_ID} 和 \`${MEMO_ID}\``)
    expect(html).toContain(`href="tiny-todo://tasks/${TASK_ID}"`)
    expect(html).toContain(`<code>${MEMO_ID}</code>`)
  })

  it('still linkifies normal URLs and leaves raw HTML inert', () => {
    expect(markdown.render('https://example.com')).toContain('href="https://example.com"')
    expect(markdown.render('<img src=x onerror=alert(1)>')).not.toContain('<img')
  })
})

describe('entity references show their names', () => {
  it('replaces a bare task ID with a title chip and a status dot', () => {
    const html = markdown.render(`看 ${TASK_ID} 后`, { resolveRef: resolver(), missingRefLabel: '已失效引用' })
    expect(html).not.toContain(`>${TASK_ID}<`)
    expect(html).toContain('嵌套渲染收尾 · 子 Proposal 归属文案')
    expect(html).toContain('class="md-ref md-ref-task"')
    expect(html).toContain('data-status="doing"')
    expect(html).toContain(`href="tiny-todo://tasks/${TASK_ID}"`)
  })

  it('maps task progress to todo / doing / done dots', () => {
    const r = resolver()
    const done = markdown.render('task_0000aaaa', { resolveRef: r })
    expect(done).toContain('data-status="done"')
    const todo = markdown.render('task_0000bbbb', { resolveRef: r })
    expect(todo).toContain('data-status="todo"')
    const memo = markdown.render(MEMO_ID, { resolveRef: r })
    expect(memo).toContain('Retro · 嵌套渲染契约收口')
    expect(memo).toContain('md-ref-memo')
  })

  it('shows the title for a pasted tiny-todo URI instead of the raw URI', () => {
    const href = `tiny-todo://projects/tinytodo/tasks/${TASK_ID}`
    const html = markdown.render(`见 ${href}`, { resolveRef: resolver() })
    expect(html).toContain('嵌套渲染收尾 · 子 Proposal 归属文案')
    expect(html).not.toContain(`>${href}<`)
  })

  it('renders a Stage URI as a chip labelled with the stage file name', () => {
    const href = 'tiny-todo://projects/tinytodo/stages/Stage84.md'
    const html = markdown.render(`审计 ${href}`, { resolveRef: resolver() })
    expect(html).toContain('md-ref md-ref-stage')
    expect(html).toContain('Stage84.md')
    expect(html).not.toContain(`>${href}<`)
    expect(html).toContain(`href="${href}"`)
  })

  it('renders a Research URI as a chip labelled with the report file name', () => {
    const href = 'tiny-todo://projects/tinytodo/research/Research%20A.md'
    const html = markdown.render(`报告 ${href}`, { resolveRef: resolver() })
    expect(html).toContain('md-ref md-ref-research')
    expect(html).toContain('Research%20A.md')
    expect(html).not.toContain(`>${href}<`)
    expect(html).toContain(`href="${href}"`)
  })

  it('degrades an unknown bare ID to a dead chip that still routes', () => {
    const html = markdown.render('看 task_deadbeef99 吧', {
      resolveRef: resolver(),
      missingRefLabel: '已失效引用',
    })
    expect(html).toContain('md-ref-dead')
    expect(html).toContain('已失效引用')
    expect(html).toContain('href="tiny-todo://tasks/task_deadbeef99"')
  })

  it('keeps an explicit markdown label on a todo link', () => {
    const html = markdown.render(`[我写的标签](tiny-todo://tasks/${TASK_ID})`, { resolveRef: resolver() })
    expect(html).toContain('md-ref')
    expect(html).toContain('我写的标签')
    expect(html).not.toContain('嵌套渲染收尾')
  })

  it('keeps raw text when no resolver is supplied (exports, plain docs)', () => {
    const html = markdown.render(`见 ${TASK_ID}`)
    expect(html).toContain(`>${TASK_ID}<`)
    expect(html).not.toContain('md-ref')
  })
})
