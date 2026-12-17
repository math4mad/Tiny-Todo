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

  it('highlights code without dropping whitespace or duplicating tokens', () => {
    const code = "export type Kind = 'review-accept' | 'review-return'\nconst n = 42"
    const html = markdown.render('```ts\n' + code + '\n```')
    const inside = html.match(/<code[^>]*>([\s\S]*?)<\/code>/)![1]
    expect(inside.replace(/<[^>]+>/g, '')).toBe(`${code}\n`)
    expect(html).toContain('<span class="tok-keyword">export</span>')
  })

  it('renders a task list with a disabled checkbox', () => {
    const html = markdown.render('- [x] done')
    expect(html).toContain('memo-task-item')
    expect(html).toContain('checked')
    expect(html).toContain('disabled')
  })

  it('walks nested lists instead of recursing forever', () => {
    const html = markdown.render('- a\n  - b\n    - c')
    expect(html.match(/<ul>/g)).toHaveLength(3)
    expect(html).toContain('<p>c</p>')
  })

  it('keeps a task list nested under a bullet list', () => {
    const html = markdown.render('- plan\n  - [ ] draft')
    expect(html.match(/<ul>/g)).toHaveLength(2)
    expect(html).toContain('memo-task-item')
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

describe('markdown read-only depth (Nib-2)', () => {
  it('aligns table columns from the delimiter row', () => {
    const html = markdown.render('| a | b | c |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |')
    expect(html).toContain('<th style="text-align:left">a</th>')
    expect(html).toContain('<th style="text-align:center">b</th>')
    expect(html).toContain('<th style="text-align:right">c</th>')
    expect(html).toContain('<td style="text-align:center">2</td>')
  })

  it('allows inline code and links inside cells', () => {
    const html = markdown.render('| a |\n| --- |\n| `x` [y](https://e.com) |')
    expect(html).toContain('<code>x</code>')
    expect(html).toContain('href="https://e.com"')
  })

  it('renders known containers, keeps unknown ones neutral', () => {
    expect(markdown.render('::: tip\nbe nice\n:::')).toContain('md-container-tip')
    const unknown = markdown.render('::: mystery\nstill here\n:::')
    expect(unknown).toContain('md-container-mystery')
    expect(unknown).toContain('still here')
  })

  it('generates a toc with a level range', () => {
    const doc = ['# One', '## Two', '### Three', '::: toc 2-3', ':::'].join('\n\n')
    const html = markdown.render(doc)
    expect(html).toContain('md-toc')
    expect(html).toContain('href="#two"')
    expect(html).toContain('href="#three"')
    expect(html).not.toContain('href="#one"')
  })

  it('recognises GitHub alerts', () => {
    const html = markdown.render('> [!WARNING]\n> careful')
    expect(html).toContain('md-alert-warning')
    expect(html).toContain('Warning')
    expect(html).toContain('careful')
  })

  it('treats a plain quote as a quote, not an alert', () => {
    const html = markdown.render('> just a quote')
    expect(html).not.toContain('md-alert')
    expect(html).toContain('<blockquote>')
  })

  it('colours fenced code and keeps ~~~ fences', () => {
    expect(markdown.render('```ts\nconst a = 1\n```')).toContain('tok-keyword')
    expect(markdown.render('~~~js\nlet b = 2\n~~~')).toContain('tok-keyword')
  })

  it('shows front matter verbatim instead of parsing it', () => {
    const html = markdown.render('---\ntitle: x\n---\n\nbody')
    expect(html).toContain('md-frontmatter')
    expect(html).toContain('title: x')
    expect(html).not.toContain('<hr>')
  })

  it('escapes HTML inside code fences', () => {
    expect(markdown.render('```\n<script>\n```')).toContain('&lt;script&gt;')
  })
})
