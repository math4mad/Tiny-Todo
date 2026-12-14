import { describe, expect, it } from 'vitest'
import { markdown } from '../src/lib/markdown'
import { unmd, type MdNode } from '../src/lib/markdown/unmd'

const text = (value: string): MdNode => ({ text: value })

describe('unmd: rendered blocks back to markdown (Nib-3)', () => {
  it('edits a paragraph without touching anything else', () => {
    const doc = [
      { tag: 'H1', children: [text('Title')] },
      { tag: 'P', children: [text('Hello')] },
    ]
    expect(unmd(doc)).toBe('# Title\n\nHello\n')
  })

  it('serializes emphasis, code, links and images', () => {
    const nodes: MdNode[] = [
      {
        tag: 'P',
        children: [
          { tag: 'STRONG', children: [text('bold')] },
          text(' and '),
          { tag: 'EM', children: [text('soft')] },
          text(' '),
          { tag: 'CODE', children: [text('x')] },
          text(' '),
          { tag: 'A', href: 'https://e.com', children: [text('link')] },
          text(' '),
          { tag: 'IMG', src: 'a.png', alt: 'pic' },
        ],
      },
    ]
    expect(unmd(nodes)).toBe('**bold** and *soft* `x` [link](https://e.com) ![pic](a.png)\n')
  })

  it('keeps list shape, numbering and task state', () => {
    const nodes: MdNode[] = [
      {
        tag: 'UL',
        children: [
          { tag: 'LI', children: [{ tag: 'P', children: [text('one')] }] },
          {
            tag: 'LI',
            class: 'memo-task-item memo-task-done',
            children: [{ tag: 'INPUT', checked: true }, { tag: 'P', children: [text('two')] }],
          },
        ],
      },
      {
        tag: 'OL',
        children: [
          { tag: 'LI', children: [{ tag: 'P', children: [text('first')] }] },
          { tag: 'LI', children: [{ tag: 'P', children: [text('second')] }] },
        ],
      },
    ]
    expect(unmd(nodes)).toBe('- one\n- [x] two\n\n1. first\n2. second\n')
  })

  it('re-fences code with its language and keeps blank lines inside', () => {
    const nodes: MdNode[] = [
      { tag: 'PRE', children: [{ tag: 'CODE', lang: 'ts', children: [text('const a = 1\n\nconst b = 2')] }] },
    ]
    const out = unmd(nodes)
    expect(out).toBe('```ts\nconst a = 1\n\nconst b = 2\n```\n')
    expect(markdown.render(out)).toContain('language-ts')
  })

  it('writes table alignment back as a delimiter row', () => {
    const nodes: MdNode[] = [
      {
        tag: 'TABLE',
        children: [
          {
            tag: 'THEAD',
            children: [
              {
                tag: 'TR',
                children: [
                  { tag: 'TH', align: 'left', children: [text('a')] },
                  { tag: 'TH', align: 'center', children: [text('b')] },
                  { tag: 'TH', align: 'right', children: [text('c')] },
                ],
              },
            ],
          },
          {
            tag: 'TBODY',
            children: [
              {
                tag: 'TR',
                children: [
                  { tag: 'TD', children: [text('1')] },
                  { tag: 'TD', children: [text('2')] },
                  { tag: 'TD', children: [text('3')] },
                ],
              },
            ],
          },
        ],
      },
    ]
    expect(unmd(nodes)).toBe('| a | b | c |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |\n')
  })

  it('rebuilds alerts and containers with their type', () => {
    const nodes: MdNode[] = [
      {
        tag: 'BLOCKQUOTE',
        class: 'md-alert md-alert-warning',
        type: 'warning',
        children: [
          { tag: 'P', class: 'md-alert-title', children: [text('Warning')] },
          { tag: 'P', children: [text('careful')] },
        ],
      },
      {
        tag: 'DIV',
        class: 'md-container md-container-tip',
        type: 'tip',
        children: [
          { tag: 'DIV', class: 'md-container-title', children: [text('tip')] },
          { tag: 'P', children: [text('be nice')] },
        ],
      },
    ]
    expect(unmd(nodes)).toBe('> [!WARNING]\n> careful\n\n::: tip\nbe nice\n:::\n')
  })

  it('escapes text that would otherwise become markup', () => {
    expect(unmd([{ tag: 'P', children: [text('2 * 3 = 6')] }])).toBe('2 \\* 3 = 6\n')
    expect(unmd([{ tag: 'P', children: [text('# not a heading')] }])).toBe('\\# not a heading\n')
  })

  it('round-trips a representative document through render → unmd', () => {
    const source = [
      '# Title',
      '',
      'A paragraph with **bold**, `code` and [a link](https://example.com).',
      '',
      '- one',
      '- [x] done',
      '',
      '> [!TIP]',
      '> keep it short',
      '',
      '::: tip',
      'be nice',
      ':::',
      '',
      '| a | b |',
      '| :--- | ---: |',
      '| 1 | 2 |',
      '',
      '```ts',
      'const a = 1',
      '```',
    ].join('\n')

    // The model the renderer's DOM would produce for that source.
    const model: MdNode[] = [
      { tag: 'H1', children: [text('Title')] },
      {
        tag: 'P',
        children: [
          text('A paragraph with '),
          { tag: 'STRONG', children: [text('bold')] },
          text(', '),
          { tag: 'CODE', children: [text('code')] },
          text(' and '),
          { tag: 'A', href: 'https://example.com', children: [text('a link')] },
          text('.'),
        ],
      },
      {
        tag: 'UL',
        children: [
          { tag: 'LI', children: [{ tag: 'P', children: [text('one')] }] },
          {
            tag: 'LI',
            class: 'memo-task-item memo-task-done',
            children: [{ tag: 'INPUT', checked: true }, { tag: 'P', children: [text('done')] }],
          },
        ],
      },
      {
        tag: 'BLOCKQUOTE',
        class: 'md-alert md-alert-tip',
        type: 'tip',
        children: [
          { tag: 'P', class: 'md-alert-title', children: [text('Tip')] },
          { tag: 'P', children: [text('keep it short')] },
        ],
      },
      {
        tag: 'DIV',
        class: 'md-container md-container-tip',
        type: 'tip',
        children: [
          { tag: 'DIV', class: 'md-container-title', children: [text('tip')] },
          { tag: 'P', children: [text('be nice')] },
        ],
      },
      {
        tag: 'TABLE',
        children: [
          {
            tag: 'THEAD',
            children: [
              {
                tag: 'TR',
                children: [
                  { tag: 'TH', align: 'left', children: [text('a')] },
                  { tag: 'TH', align: 'right', children: [text('b')] },
                ],
              },
            ],
          },
          {
            tag: 'TBODY',
            children: [
              {
                tag: 'TR',
                children: [
                  { tag: 'TD', children: [text('1')] },
                  { tag: 'TD', children: [text('2')] },
                ],
              },
            ],
          },
        ],
      },
      { tag: 'PRE', children: [{ tag: 'CODE', lang: 'ts', children: [text('const a = 1')] }] },
    ]

    // Along the way the alert gets a normalised title paragraph and the table
    // its delimiter row — both are the documented rewrite rules (Nib-6).
    expect(unmd(model)).toBe(source + '\n')
    expect(markdown.render(unmd(model))).toBe(markdown.render(source))
  })
})
