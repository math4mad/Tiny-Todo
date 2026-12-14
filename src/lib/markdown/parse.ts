/**
 * Block parser (Nib-1).
 *
 * Line oriented on purpose: every block keeps the absolute offset of the lines
 * it was built from, so the same tree can render HTML and later answer "which
 * source range is this rendered node?" (Nib-4).
 *
 * Nothing here is CommonMark-complete — that is the point. The constructs the
 * app actually shows are supported, and the ones that are not are listed in
 * `docs/markdown.md` (Nib-6) instead of being half-rendered.
 */
import { parseInline } from './inline'
import type { Align, Block, Inline } from './types'

/** One source line: `start`/`end` are absolute, `offset` skips a stripped prefix. */
export interface Line {
  start: number
  end: number
  offset: number
}

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
const QUOTE = /^ {0,3}> ?/
const CONTAINER = /^ {0,3}:::+\s*([^\s:]*)\s*(.*)$/
const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/
const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i
const TASK = /^\[([ xX])\][ \t]+/
const TABLE_DELIM = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/

export function splitLines(source: string, from = 0, to = source.length): Line[] {
  const lines: Line[] = []
  let at = from
  while (at <= to) {
    const next = source.indexOf('\n', at)
    const end = next === -1 || next > to ? to : next
    lines.push({ start: at, end, offset: 0 })
    if (next === -1 || next >= to) break
    at = next + 1
  }
  return lines
}

const content = (source: string, line: Line): string =>
  source.slice(line.start + line.offset, line.end)

const at = (line: Line, index: number): number => line.start + line.offset + index

const isBlank = (source: string, line: Line): boolean => content(source, line).trim() === ''

/** The absolute range covering `lines[from..to]`, prefix included. */
function spanOf(lines: Line[], from: number, to: number): { start: number; end: number } {
  return { start: lines[from].start, end: lines[Math.min(to, lines.length - 1)].end }
}

/** Splits a table row on unescaped pipes and keeps each cell's source offset. */
function cells(source: string, line: Line): { text: string; start: number }[] {
  const raw = content(source, line)
  const base = line.start + line.offset
  const out: { text: string; start: number }[] = []
  let cellStart = 0
  let text = ''
  // A leading pipe is decoration, not an empty first cell.
  if (raw.trimStart().startsWith('|')) {
    cellStart = raw.indexOf('|') + 1
    text = ''
  }
  for (let i = cellStart; i < raw.length; i += 1) {
    const ch = raw[i]
    if (ch === '\\' && raw[i + 1] === '|') {
      text += '|'
      i += 1
      continue
    }
    if (ch === '|') {
      out.push({ text, start: base + cellStart })
      cellStart = i + 1
      text = ''
      continue
    }
    text += ch
  }
  if (text.trim() !== '' || out.length === 0) out.push({ text, start: base + cellStart })
  return out
}

function cellInlines(source: string, cell: { text: string; start: number }): Inline[] {
  const lead = cell.text.length - cell.text.trimStart().length
  const trimmed = cell.text.trim()
  if (!trimmed) return []
  const start = cell.start + lead
  return parseInline(source, start, start + trimmed.length)
}

function alignment(row: { text: string }[]): Align[] {
  return row.map((cell) => {
    const value = cell.text.trim()
    if (!/^:?-+:?$/.test(value)) return null
    if (value.startsWith(':') && value.endsWith(':')) return 'center'
    if (value.endsWith(':')) return 'right'
    if (value.startsWith(':')) return 'left'
    return null
  })
}

/** True when this line opens a block that a paragraph must not swallow. */
function startsBlock(source: string, line: Line): boolean {
  const text = content(source, line)
  if (FENCE.test(text) || HEADING.test(text) || RULE.test(text) || QUOTE.test(text)) return true
  if (LIST_ITEM.test(text)) return true
  if (CONTAINER.test(text)) return true
  return false
}

export function parseMarkdown(source: string): Block[] {
  const lines = splitLines(source)
  const blocks = parseBlocks(source, lines)
  const first = lines[0]
  if (!first) return blocks
  // Front matter is only front matter at byte 0 — a `---` later is a rule.
  if (first.start === 0 && content(source, first).trim() === '---') {
    const close = lines.findIndex((line, index) => index > 0 && content(source, line).trim() === '---')
    if (close > 0) {
      const end = lines[close]
      return [
        {
          kind: 'frontmatter',
          span: { start: 0, end: end.end },
          text: source.slice(first.end + 1, end.start),
        },
        ...parseBlocks(source, lines.slice(close + 1)),
      ]
    }
  }
  return blocks
}

function parseBlocks(source: string, lines: Line[]): Block[] {
  return parseRange(source, lines, 0, lines.length)
}

function parseRange(source: string, lines: Line[], from: number, to: number): Block[] {
  const out: Block[] = []
  let i = from

  while (i < to) {
    const line = lines[i]
    if (isBlank(source, line)) {
      i += 1
      continue
    }
    const text = content(source, line)

    const fence = FENCE.exec(text)
    if (fence) {
      const marker = fence[1]
      const close = findFenceClose(source, lines, i + 1, to, marker)
      const body = close === -1
        ? lines.slice(i + 1, to).map((l) => content(source, l)).join('\n')
        : lines.slice(i + 1, close).map((l) => content(source, l)).join('\n')
      out.push({
        kind: 'code',
        span: spanOf(lines, i, close === -1 ? to - 1 : close),
        variant: fence[2] || undefined,
        text: body,
      })
      i = close === -1 ? to : close + 1
      continue
    }

    const heading = HEADING.exec(text)
    if (heading) {
      const start = at(line, headingOffset(text, heading[1].length, heading[2]))
      out.push({
        kind: 'heading',
        level: heading[1].length,
        span: spanOf(lines, i, i),
        inline: parseInline(source, start, start + heading[2].length),
      })
      i += 1
      continue
    }

    if (RULE.test(text)) {
      out.push({ kind: 'hr', span: spanOf(lines, i, i) })
      i += 1
      continue
    }

    // `$$` on its own line opens a display-math block (Nib-6).
    if (text.trim().startsWith('$$')) {
      const firstLine = text.trim()
      const inlineEnd = firstLine.length > 4 ? firstLine.lastIndexOf('$$') : -1
      let close = -1
      if (inlineEnd > 0) close = i
      else {
        for (let j = i + 1; j < to; j += 1) {
          if (content(source, lines[j]).trim().endsWith('$$')) {
            close = j
            break
          }
        }
      }
      const stop = close === -1 ? to - 1 : close
      const inner = [text.trim().slice(2), ...lines.slice(i + 1, stop + 1).map((l) => content(source, l))]
        .join('\n')
        .replace(/\$\$\s*$/, '')
        .trim()
      out.push({ kind: 'math', span: spanOf(lines, i, stop), text: inner })
      i = close === -1 ? to : close + 1
      continue
    }

    const container = CONTAINER.exec(text)
    if (container && container[1] && text.trim() !== ':::') {
      const close = findContainerClose(source, lines, i + 1, to)
      const inner = lines.slice(i + 1, close === -1 ? to : close)
      const variant = container[1] || 'note'
      out.push({
        kind: 'container',
        variant,
        text: container[2]?.trim() || undefined,
        span: spanOf(lines, i, close === -1 ? to - 1 : close),
        children: parseRange(source, inner, 0, inner.length),
      })
      i = close === -1 ? to : close + 1
      continue
    }

    if (QUOTE.test(text)) {
      const inner: Line[] = []
      let j = i
      while (j < to) {
        const current = lines[j]
        const currentText = content(source, current)
        const prefix = QUOTE.exec(currentText)
        if (!prefix) break
        inner.push({
          start: current.start,
          end: current.end,
          offset: current.offset + prefix[0].length,
        })
        j += 1
      }
      if (inner.length) {
        const first = inner[0]
        const alert = ALERT.exec(content(source, first))
        if (alert) {
          first.offset += alert[0].length
          out.push({
            kind: 'alert',
            variant: alert[1].toLowerCase(),
            span: spanOf(lines, i, j - 1),
            children: parseRange(source, inner, 0, inner.length),
          })
        } else {
          out.push({
            kind: 'quote',
            span: spanOf(lines, i, j - 1),
            children: parseRange(source, inner, 0, inner.length),
          })
        }
        i = j
        continue
      }
    }

    if (LIST_ITEM.test(text)) {
      const list = parseList(source, lines, i, to)
      out.push(list.block)
      i = list.next
      continue
    }

    // A table needs its delimiter row before we commit to it.
    if (i + 1 < to && text.includes('|') && TABLE_DELIM.test(content(source, lines[i + 1]))) {
      const head = cells(source, line)
      const align = alignment(cells(source, lines[i + 1]))
      const rows: Inline[][][] = []
      let j = i + 2
      while (j < to && !isBlank(source, lines[j]) && content(source, lines[j]).includes('|')) {
        rows.push(cells(source, lines[j]).map((cell) => cellInlines(source, cell)))
        j += 1
      }
      out.push({
        kind: 'table',
        span: spanOf(lines, i, j - 1),
        header: head.map((cell) => cellInlines(source, cell)),
        align,
        rows,
      })
      i = j
      continue
    }

    // Paragraph: run until a blank line or the start of another block.
    let j = i + 1
    while (j < to && !isBlank(source, lines[j]) && !startsBlock(source, lines[j])) {
      if (j + 1 < to && content(source, lines[j]).includes('|') && TABLE_DELIM.test(content(source, lines[j + 1]))) break
      j += 1
    }
    const start = line.start + line.offset
    const end = lines[j - 1].end
    out.push({ kind: 'paragraph', span: { start, end }, inline: parseInline(source, start, end) })
    i = j
  }

  return out
}

function findFenceClose(source: string, lines: Line[], from: number, to: number, marker: string): number {
  const char = marker[0]
  for (let i = from; i < to; i += 1) {
    const text = content(source, lines[i]).trim()
    if (text.length >= marker.length && /^(.)\1*$/.test(text) && text[0] === char) return i
  }
  return -1
}

function findContainerClose(source: string, lines: Line[], from: number, to: number): number {
  let depth = 1
  for (let i = from; i < to; i += 1) {
    const text = content(source, lines[i]).trim()
    if (!text.startsWith(':::')) continue
    if (text === ':::') {
      depth -= 1
      if (depth === 0) return i
    } else {
      depth += 1
    }
  }
  return -1
}

/** Heading text starts after `## ` — or, for `# #x`, at the first non-space. */
function headingOffset(text: string, level: number, label: string): number {
  const found = text.indexOf(label, level)
  return found === -1 ? level : found
}

interface ListParse {
  block: Block
  next: number
}

function parseList(source: string, lines: Line[], from: number, to: number): ListParse {
  const first = LIST_ITEM.exec(content(source, lines[from]))!
  const indent = first[1].length
  const ordered = /\d/.test(first[2])
  const items: Block[] = []
  let i = from
  let lastLine = from

  while (i < to) {
    const line = lines[i]
    const text = content(source, line)
    if (isBlank(source, line)) {
      // A blank line only stays inside the list if the next line continues it.
      if (i + 1 < to && LIST_ITEM.test(content(source, lines[i + 1]))) {
        i += 1
        continue
      }
      break
    }
    const item = LIST_ITEM.exec(text)
    if (item && item[1].length === indent && /\d/.test(item[2]) === ordered) {
      const markerEnd = indent + item[2].length + (item[3].length || 1)
      // Offsets are absolute: a nested list line already carries its parent's
      // prefix, so marker widths are added to it, never replace it.
      const bodyOffset = line.offset + Math.min(markerEnd, text.length)
      const inner: Line[] = [{ start: line.start, end: line.end, offset: bodyOffset }]
      let j = i + 1
      while (j < to) {
        const nextLine = lines[j]
        if (isBlank(source, nextLine)) {
          if (j + 1 < to) {
            const after = content(source, lines[j + 1])
            const nextItem = LIST_ITEM.exec(after)
            const indented = /^\s+/.test(after) && after.trim() !== ''
            if (nextItem && nextItem[1].length === indent && /\d/.test(nextItem[2]) === ordered) break
            if (!indented) break
          }
          inner.push({ start: nextLine.start, end: nextLine.end, offset: nextLine.end - nextLine.start })
          j += 1
          continue
        }
        const nextText = content(source, nextLine)
        const nextItem = LIST_ITEM.exec(nextText)
        if (nextItem) {
          if (nextItem[1].length <= indent) break
          // A nested list keeps its own indentation relative to this item.
          const strip = Math.min(nextItem[1].length, indent + 2)
          inner.push({ start: nextLine.start, end: nextLine.end, offset: nextLine.offset + strip })
          j += 1
          continue
        }
        if (/^ {0,3}(`{3,}|~{3,})/.test(nextText) || !/^\s*/.test(nextText)) {
          inner.push({ start: nextLine.start, end: nextLine.end, offset: nextLine.offset })
          j += 1
          continue
        }
        const lead = nextText.length - nextText.trimStart().length
        inner.push({ start: nextLine.start, end: nextLine.end, offset: nextLine.offset + Math.min(lead, indent + 2) })
        j += 1
      }

      const task = TASK.exec(content(source, inner[0]))
      if (task) inner[0].offset += task[0].length
      const children = parseRange(source, inner, 0, inner.length)
      items.push({
        kind: 'listItem',
        span: { start: line.start, end: lines[Math.max(i, j - 1)].end },
        marker: item[2],
        task: Boolean(task),
        checked: task ? task[1].toLowerCase() === 'x' : undefined,
        children,
      })
      lastLine = Math.max(i, j - 1)
      i = j
      continue
    }
    break
  }

  return {
    block: {
      kind: 'list',
      ordered,
      level: indent,
      span: spanOf(lines, from, lastLine),
      children: items,
    },
    next: i,
  }
}
