/**
 * Source ↔ rendered mapping for the two panes (Nib-4).
 *
 * Both directions use one thing: for each block, the ordered list of *text*
 * runs it renders, each with its source span. Concatenating those runs gives
 * the block's rendered text, so a DOM text offset can be turned into a source
 * offset and back without a second parse.
 *
 * Markers (`**`, `[`, `` ` ``) are never part of a run, which is why selecting
 * `**a phrase**` highlights `a phrase` only.
 */
import { textRanges } from './inline'
import type { Block, TextRange } from './types'

/** A highlighted range inside a block's rendered text. */
export interface BlockHit {
  block: number
  from: number
  to: number
}

/** Every text run a block renders, in DOM order. */
export function blockTextRuns(block: Block, source: string, out: TextRange[] = []): TextRange[] {
  switch (block.kind) {
    case 'heading':
    case 'paragraph':
      textRanges(block.inline ?? [], out)
      break
    case 'code':
    case 'frontmatter': {
      const text = block.text ?? ''
      const start = source.indexOf(text, block.span.start)
      if (text && start !== -1) out.push({ start, end: start + text.length, text })
      break
    }
    case 'table':
      for (const cell of block.header ?? []) textRanges(cell, out)
      for (const row of block.rows ?? []) for (const cell of row) textRanges(cell, out)
      break
    case 'quote':
    case 'alert':
    case 'container':
    case 'list':
    case 'listItem':
      for (const child of block.children ?? []) blockTextRuns(child, source, out)
      break
    default:
      break
  }
  return out
}

/** Length of a run as the DOM counts it (breaks contribute nothing). */
const runLength = (range: TextRange): number => range.text.length

/**
 * The rendered ranges a source selection covers. A selection that only touches
 * markers (e.g. just the `**` pair) yields no hit on purpose.
 */
export function sourceSelectionHits(
  blocks: Block[],
  source: string,
  start: number,
  end: number,
): BlockHit[] {
  const hits: BlockHit[] = []
  blocks.forEach((block, index) => {
    let cursor = 0
    for (const run of blockTextRuns(block, source)) {
      const length = runLength(run)
      const from = Math.max(start, run.start)
      const to = Math.min(end, run.end)
      if (to > from) {
        hits.push({
          block: index,
          from: cursor + (from - run.start),
          to: cursor + (to - run.start),
        })
      }
      cursor += length
    }
  })
  return hits
}

/** Rendered text offset inside a block → absolute source offset. */
export function renderedOffsetToSource(
  block: Block,
  source: string,
  offset: number,
): number | null {
  let cursor = 0
  let last: TextRange | null = null
  for (const run of blockTextRuns(block, source)) {
    const length = runLength(run)
    // A boundary belongs to the run that starts there, not the one ending there.
    if (offset < cursor + length) return run.start + Math.max(0, offset - cursor)
    last = run
    cursor += length
  }
  if (last) return last.end
  return null
}

/** Absolute source offset → rendered text offset inside the block that owns it. */
export function sourceOffsetToRendered(block: Block, source: string, offset: number): number | null {
  let cursor = 0
  let last: TextRange | null = null
  for (const run of blockTextRuns(block, source)) {
    if (offset >= run.start && offset < run.end) return cursor + (offset - run.start)
    last = run
    cursor += runLength(run)
  }
  if (last && offset === last.end) return cursor
  return null
}

/** True when a source offset falls inside any block of this document. */
export function blockIndexAtSource(blocks: Block[], offset: number): number {
  for (let i = 0; i < blocks.length; i += 1) {
    const span = blocks[i].span
    if (offset >= span.start && offset <= span.end) return i
  }
  return blocks.length ? blocks.length - 1 : -1
}

/** The nearest existing block index for a rendered selection. */
export function blockIndexAtRendered(blocks: Block[], index: number): number {
  if (index >= 0 && index < blocks.length) return index
  return Math.max(0, Math.min(index, blocks.length - 1))
}
