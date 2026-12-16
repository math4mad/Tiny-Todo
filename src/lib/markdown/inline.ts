/**
 * Inline Markdown (Nib-1): emphasis, code spans, links, images, breaks and the
 * two link shapes this app pastes around — `https://…` and `tiny-todo://…`.
 *
 * Every token keeps the span of its *markers*, so a selection of `**a phrase**`
 * can highlight just `a phrase` (its child text node) while Nib-4 still knows
 * where the whole construct starts.
 */
import type { Inline, Span, TextRange } from './types'

const ESCAPABLE = '\\`*_{}[]()#+-.!|~<>'

/**
 * Bare URLs, plus bare entity IDs (`task_7e4e2f0177b4`, `memo_ebdd9a941507`)
 * pasted into notes — Notion renders those as mention chips, so the inline
 * parser turns them into links to the same place the URI would go.
 */
const BARE_LINK = /(?:https?:\/\/|tiny-todo:\/\/)[^\s<>"'`]+|\b(?:task|memo)_[0-9a-f]{4,}\b/g

const BARE_ENTITY_ID = /^(task|memo)_[0-9a-f]{4,}$/

function bareEntityHref(id: string): string {
  const kind = id.startsWith('task_') ? 'tasks' : 'memos'
  return `tiny-todo://${kind}/${id}`
}

/** Trailing punctuation that belongs to the sentence, not the URL. */
function trimUrl(url: string): string {
  let out = url.replace(/[.,;:!?、。]+$/, '')
  while (out.endsWith(')') && (out.match(/\(/g)?.length ?? 0) < (out.match(/\)/g)?.length ?? 0)) {
    out = out.slice(0, -1)
  }
  return out
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function textNode(text: string, span: Span): Inline {
  return { kind: 'text', text, span }
}

/** Splits plain text into text nodes, linkifying bare URLs on the way. */
function pushText(out: Inline[], source: string, from: number, to: number): void {
  if (to <= from) return
  const chunk = source.slice(from, to)
  BARE_LINK.lastIndex = 0
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = BARE_LINK.exec(chunk)) !== null) {
    const raw = match[0]
    const entityId = BARE_ENTITY_ID.test(raw) ? raw : null
    const text = entityId ?? trimUrl(raw)
    const href = entityId ? bareEntityHref(entityId) : text
    if (match.index > cursor) {
      out.push(textNode(chunk.slice(cursor, match.index), { start: from + cursor, end: from + match.index }))
    }
    out.push({
      kind: 'link',
      text,
      href,
      span: { start: from + match.index, end: from + match.index + text.length },
    })
    cursor = match.index + text.length
  }
  if (cursor < chunk.length) out.push(textNode(chunk.slice(cursor), { start: from + cursor, end: to }))
}

/** Finds `delim` at or after `from`, with a non-space character before it. */
function findClose(source: string, delim: string, from: number, end: number): number {
  let at = from
  while (at < end) {
    const found = source.indexOf(delim, at)
    if (found === -1 || found + delim.length > end) return -1
    if (found > from && !/\s/.test(source[found - 1])) return found
    at = found + 1
  }
  return -1
}

function parseLinkTarget(source: string, open: number, end: number): { href: string; title?: string; close: number } | null {
  // `open` points at '(' — allow one level of balanced parens in the URL.
  let depth = 0
  let at = open
  while (at < end) {
    const ch = source[at]
    if (ch === '(') depth += 1
    else if (ch === ')') {
      depth -= 1
      if (depth === 0) break
    } else if (ch === '\n') return null
    at += 1
  }
  if (at >= end || source[at] !== ')') return null
  const inner = source.slice(open + 1, at).trim()
  const titled = /^(\S+)\s+"([^"]*)"$/.exec(inner)
  if (titled) return { href: titled[1], title: titled[2], close: at + 1 }
  return { href: inner, close: at + 1 }
}

export function parseInline(source: string, start: number, end: number): Inline[] {
  const out: Inline[] = []
  let textStart = start
  let i = start

  const flush = (upto: number) => {
    if (upto > textStart) pushText(out, source, textStart, upto)
  }

  while (i < end) {
    const ch = source[i]

    if (ch === '\\' && i + 1 < end && ESCAPABLE.includes(source[i + 1])) {
      flush(i)
      out.push(textNode(source[i + 1], { start: i, end: i + 2 }))
      i += 2
      textStart = i
      continue
    }

    if (ch === '`') {
      let run = 0
      while (source[i + run] === '`') run += 1
      const delim = '`'.repeat(run)
      const close = source.indexOf(delim, i + run)
      if (close !== -1 && close + run <= end) {
        flush(i)
        let code = source.slice(i + run, close).replace(/\n/g, ' ')
        if (code.length > 1 && code.startsWith(' ') && code.endsWith(' ')) code = code.slice(1, -1)
        out.push({ kind: 'code', text: code, span: { start: i, end: close + run } })
        i = close + run
        textStart = i
        continue
      }
      i += run
      continue
    }

    if (ch === '$' && source[i + 1] !== ' ' && source[i + 1] !== '$') {
      // Inline math: `$a^2$`. A lone `$` in prose stays text.
      const close = source.indexOf('$', i + 1)
      if (close !== -1 && close < end && !/\s/.test(source[close - 1] ?? ' ')) {
        flush(i)
        out.push({
          kind: 'math',
          text: source.slice(i + 1, close),
          span: { start: i, end: close + 1 },
        })
        i = close + 1
        textStart = i
        continue
      }
      i += 1
      continue
    }

    if (ch === '~' && source[i + 1] === '~') {
      const close = findClose(source, '~~', i + 2, end)
      if (close !== -1) {
        flush(i)
        out.push({
          kind: 'del',
          text: source.slice(i + 2, close),
          span: { start: i, end: close + 2 },
          children: parseInline(source, i + 2, close),
        })
        i = close + 2
        textStart = i
        continue
      }
      i += 1
      continue
    }

    if (ch === '*' || ch === '_') {
      const double = source[i + 1] === ch
      const delim = double ? ch + ch : ch
      const close = findClose(source, delim, i + delim.length, end)
      if (close !== -1 && !(double && source[close - 1] === ch && source[i + 2] === ch)) {
        const innerStart = i + delim.length
        flush(i)
        out.push({
          kind: double ? 'strong' : 'em',
          text: source.slice(innerStart, close),
          span: { start: i, end: close + delim.length },
          children: parseInline(source, innerStart, close),
        })
        i = close + delim.length
        textStart = i
        continue
      }
      i += delim.length
      continue
    }

    if (ch === '!' && source[i + 1] === '[') {
      const labelClose = source.indexOf(']', i + 2)
      if (labelClose !== -1 && source[labelClose + 1] === '(') {
        const target = parseLinkTarget(source, labelClose + 1, end)
        if (target) {
          flush(i)
          out.push({
            kind: 'image',
            text: source.slice(i + 2, labelClose),
            href: target.href,
            title: target.title,
            span: { start: i, end: target.close },
          })
          i = target.close
          textStart = i
          continue
        }
      }
      i += 2
      continue
    }

    if (ch === '[') {
      const labelClose = source.indexOf(']', i + 1)
      if (labelClose !== -1 && source[labelClose + 1] === '(') {
        const target = parseLinkTarget(source, labelClose + 1, end)
        if (target) {
          flush(i)
          out.push({
            kind: 'link',
            text: source.slice(i + 1, labelClose),
            href: target.href,
            title: target.title,
            span: { start: i, end: target.close },
            children: parseInline(source, i + 1, labelClose),
          })
          i = target.close
          textStart = i
          continue
        }
      }
      i += 1
      continue
    }

    if ((ch === 't' || ch === 'm') && (i === start || !/[A-Za-z0-9_]/.test(source[i - 1]))) {
      // Bare entity IDs are atomic: the `_` in `task_…` is not emphasis.
      const id = /^(?:task|memo)_[0-9a-f]{4,}(?![0-9a-fA-Za-z])/.exec(
        source.slice(i, Math.min(end, i + 64)),
      )
      if (id) {
        flush(i)
        out.push({
          kind: 'link',
          text: id[0],
          href: bareEntityHref(id[0]),
          span: { start: i, end: i + id[0].length },
        })
        i += id[0].length
        textStart = i
        continue
      }
    }

    if (ch === '<') {
      const auto = /^<([a-z][a-z0-9+.-]*:[^>\s]+)>/i.exec(source.slice(i, Math.min(end, i + 512)))
      if (auto) {
        flush(i)
        out.push({
          kind: 'link',
          text: auto[1],
          href: auto[1],
          span: { start: i, end: i + auto[0].length },
        })
        i += auto[0].length
        textStart = i
        continue
      }
      // Raw HTML stays text — notes can be written by an agent.
      i += 1
      continue
    }

    if (ch === '\n') {
      flush(i)
      // `breaks: true` — a single newline inside a paragraph is a line break.
      out.push({ kind: 'br', text: '\n', span: { start: i, end: i + 1 } })
      i += 1
      textStart = i
      continue
    }

    i += 1
  }

  flush(end)
  return out
}

/** Rendered text of an inline tree, markers excluded. */
export function inlineText(nodes: Inline[]): string {
  let out = ''
  for (const node of nodes) {
    if (node.kind === 'br') out += '\n'
    else if (node.kind === 'image') continue
    else if (node.children) out += inlineText(node.children)
    else out += node.text
  }
  return out
}

/**
 * Leaf text runs with their source spans — what Nib-4 uses to turn a rendered
 * selection into a markdown selection. Container markers (`**`, `[`, `` ` ``)
 * are deliberately not part of any run.
 */
export function textRanges(nodes: Inline[], out: TextRange[] = []): TextRange[] {
  for (const node of nodes) {
    if (node.kind === 'br') {
      out.push({ start: node.span.start, end: node.span.end, text: '' })
    } else if (node.kind === 'image') {
      continue
    } else if (node.kind === 'code' || node.kind === 'math') {
      const inner = node.span.start + 1
      out.push({ start: inner, end: inner + node.text.length, text: node.text })
    } else if (node.kind === 'link' && !node.children) {
      out.push({ start: node.span.start, end: node.span.end, text: node.text })
    } else if (node.children) {
      textRanges(node.children, out)
    } else {
      out.push({ start: node.span.start, end: node.span.end, text: node.text })
    }
  }
  return out
}
