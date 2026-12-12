import { describe, expect, it } from 'vitest'
import { markdown } from '../src/lib/markdown'

describe('markdown: links', () => {
  it('turns markdown todo links into anchors', () => {
    const html = markdown.render('[另一张卡](tiny-todo://projects/tinytodo/tasks/task_1)')
    expect(html).toContain('<a href="tiny-todo://projects/tinytodo/tasks/task_1"')
  })

  it('linkifies bare todo URIs pasted as plain text', () => {
    const html = markdown.render('见 tiny-todo://projects/tinytodo/tasks/task_1 这条')
    expect(html).toContain('<a href="tiny-todo://projects/tinytodo/tasks/task_1"')
  })

  it('still linkifies normal URLs and leaves raw HTML inert', () => {
    expect(markdown.render('https://example.com')).toContain('href="https://example.com"')
    expect(markdown.render('<img src=x onerror=alert(1)>')).not.toContain('<img')
  })
})
