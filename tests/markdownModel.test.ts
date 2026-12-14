import { describe, expect, it } from 'vitest'
import { markdown, parseMarkdown, textRanges } from '../src/lib/markdown'
import { memoToHtml } from '../src/lib/export'
import type { Block } from '../src/lib/markdown'

const source = [
  '# Title',
  '',
  'A paragraph with **bold** and a [link](https://example.com).',
  '',
  '- one',
  '- [x] done',
  '',
  '> quoted',
  '',
  '```ts',
  'const a = 1',
  '```',
].join('\n')

function walk(blocks: Block[], out: Block[] = []): Block[] {
  for (const block of blocks) {
    out.push(block)
    if (block.children) walk(block.children, out)
  }
  return out
}

describe('markdown model (Nib-1)', () => {
  it('parses the block types it claims to support', () => {
    const kinds = parseMarkdown(source).map((block) => block.kind)
    expect(kinds).toEqual(['heading', 'paragraph', 'list', 'quote', 'code'])
  })

  it('gives every block a real source range', () => {
    const blocks = walk(parseMarkdown(source))
    expect(blocks.length).toBeGreaterThan(5)
    for (const block of blocks) {
      expect(block.span.start).toBeGreaterThanOrEqual(0)
      expect(block.span.end).toBeLessThanOrEqual(source.length)
      expect(block.span.start).toBeLessThan(block.span.end)
    }
  })

  it('points a block at the text it was built from', () => {
    const paragraph = parseMarkdown(source).find((block) => block.kind === 'paragraph')!
    expect(source.slice(paragraph.span.start, paragraph.span.end)).toContain('A paragraph with')
    const heading = parseMarkdown(source)[0]
    expect(source.slice(heading.span.start, heading.span.end)).toBe('# Title')
  })

  it('keeps the inner span of a marked-up phrase, markers excluded', () => {
    const paragraph = parseMarkdown('a **phrase** here')[0]
    const ranges = textRanges(paragraph.inline ?? [])
    const phrase = ranges.find((range) => range.text === 'phrase')!
    expect('a **phrase** here'.slice(phrase.start, phrase.end)).toBe('phrase')
  })

  it('renders a task list with a disabled checkbox', () => {
    const html = markdown.render('- [x] done')
    expect(html).toContain('memo-task-item')
    expect(html).toContain('checked')
    expect(html).toContain('disabled')
  })

  it('escapes raw HTML instead of rendering it', () => {
    expect(markdown.render('<img src=x onerror=alert(1)>')).not.toContain('<img')
    expect(markdown.render('<b>hi</b>')).toContain('&lt;b&gt;')
  })
})

describe('markdown export shares the preview renderer (Nib-1)', () => {
  it('produces exactly the preview HTML plus the title heading', () => {
    const memo = { title: 'Note', body: source }
    expect(memoToHtml(memo)).toBe(
      '<h1 class="memo-prose-title">Note</h1>\n' + markdown.render(memo.body),
    )
  })

  it('omits the heading for an untitled memo', () => {
    expect(memoToHtml({ title: '  ', body: 'hi' })).toBe(markdown.render('hi'))
  })
})
