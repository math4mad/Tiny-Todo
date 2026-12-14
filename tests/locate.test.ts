import { describe, expect, it } from 'vitest'
import { markdown } from '../src/lib/markdown'
import {
  blockTextRuns,
  renderedOffsetToSource,
  sourceOffsetToRendered,
  sourceSelectionHits,
} from '../src/lib/markdown/locate'

function hitsOf(source: string, from: number, to: number) {
  return sourceSelectionHits(markdown.parse(source), source, from, to)
}

describe('two-way selection mapping (Nib-4)', () => {
  it('maps a whole bold run to its inner text only', () => {
    const source = 'a **phrase** here'
    const from = source.indexOf('**phrase**')
    const hits = hitsOf(source, from, from + '**phrase**'.length)
    expect(hits).toEqual([{ block: 0, from: 2, to: 8 }])
  })

  it('yields nothing when only the markers are selected', () => {
    const source = 'a **phrase** here'
    const from = source.indexOf('**')
    expect(hitsOf(source, from, from + 2)).toEqual([])
  })

  it('maps a link to its label and a code span to its content', () => {
    const source = 'see [label](https://x.example) and `code`'
    const link = source.indexOf('[label]')
    expect(hitsOf(source, link, link + '[label](https://x.example)'.length)).toEqual([
      { block: 0, from: 4, to: 9 },
    ])
    const code = source.indexOf('`code`')
    expect(hitsOf(source, code, code + 6)).toEqual([{ block: 0, from: 14, to: 18 }])
  })

  it('maps inside a fenced code block', () => {
    const source = '```ts\nconst a = 1\n```'
    const from = source.indexOf('a = 1')
    const hits = hitsOf(source, from, from + 5)
    expect(hits).toEqual([{ block: 0, from: 6, to: 11 }])
    const block = markdown.parse(source)[0]
    expect(renderedOffsetToSource(block, source, 6)).toBe(from)
  })

  it('walks list items and table cells in rendered order', () => {
    const source = '- one\n- two\n\n| a | b |\n| --- | --- |\n| c | d |'
    const blocks = markdown.parse(source)
    const runs = blocks.flatMap((block) => blockTextRuns(block, source))
    expect(runs.map((run) => run.text)).toEqual(['one', 'two', 'a', 'b', 'c', 'd'])
  })

  it('round-trips a rendered offset back to source', () => {
    const source = 'x **bold** y'
    const block = markdown.parse(source)[0]
    expect(sourceOffsetToRendered(block, source, source.indexOf('bold'))).toBe(2)
    expect(renderedOffsetToSource(block, source, 2)).toBe(source.indexOf('bold'))
  })

  it('recomputes after an edit, so offsets are never stale', () => {
    const before = 'hello'
    const after = 'hello Nib'
    expect(hitsOf(before, 0, 5)).toEqual([{ block: 0, from: 0, to: 5 }])
    expect(hitsOf(after, 6, 9)).toEqual([{ block: 0, from: 6, to: 9 }])
  })
})
