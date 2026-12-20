/**
 * Block tree → HTML (Nib-1), with the read-only depth of Nib-2: aligned tables,
 * `:::` containers (including a generated `::: toc`), GitHub alerts, fenced
 * code colouring and front matter shown as-is.
 *
 * One renderer: the memo preview, the notes field, doc panels and the HTML
 * export all come through here, so "export and preview look the same" is true
 * by construction rather than by review.
 */
import { escapeHtml, inlineText } from './inline'
import { highlight } from './highlight'
import { parseTodoUri } from '../../shared/uri'
import type { Block, EntityRef, HeadingInfo, Inline, MarkdownFeatures, RenderOptions } from './types'

const ALERT_TITLES: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
}

const EMOJI: Record<string, string> = {
  smile: '🙂', joy: '😂', heart: '❤️', thumbsup: '👍', thumbsdown: '👎',
  tada: '🎉', fire: '🔥', bug: '🐛', rocket: '🚀', check: '✅', x: '❌',
  warning: '⚠️', bulb: '💡', memo: '📝', book: '📚', clock: '🕒', star: '⭐',
}

export const DEFAULT_FEATURES: MarkdownFeatures = {
  tables: true,
  containers: true,
  alerts: true,
  highlight: true,
  toc: true,
  frontmatter: true,
  math: true,
  charts: true,
  emoji: true,
}

function featuresOf(options: RenderOptions = {}): MarkdownFeatures {
  return { ...DEFAULT_FEATURES, ...(options.features ?? {}) }
}

function slugify(text: string): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/[`*_~[\]()]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'section'
}

function emojify(text: string): string {
  return text.replace(/:([a-z0-9_+-]+):/g, (match, name: string) => EMOJI[name] ?? match)
}

const REF_ICONS: Record<string, string> = {
  memo: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h5l3 3V13.5H4z"/><path d="M9 2.5v3h3"/><path d="M6 8h4M6 10.5h4"/></svg>',
  project: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0 1 14 6v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12z"/></svg>',
  skill: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5l1.4 3.6L13 7.5l-3.6 1.4L8 12.5 6.6 8.9 3 7.5l3.6-1.4z"/></svg>',
  stage: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h5l3 3V13.5H4z"/><path d="M9 2.5v3h3"/><path d="M6 8h4M6 10.5h4"/></svg>',
  research: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2.5h4M7 2.5v3.1L4 12a1 1 0 0 0 .9 1.5h6.2A1 1 0 0 0 12 12L9 5.6V2.5"/></svg>',
}

function refIcon(ref: EntityRef): string {
  if (ref.kind === 'task') {
    return `<span class="md-ref-dot" data-status="${ref.status ?? 'todo'}" aria-hidden="true"></span>`
  }
  return `<span class="md-ref-icon" aria-hidden="true">${REF_ICONS[ref.kind] ?? ''}</span>`
}

/**
 * Todo links render as mention chips when a resolver is around: a bare ID or
 * pasted `tiny-todo://` URI shows the target's title (and a task's status dot)
 * instead of the raw handle, and an id that resolves to nothing degrades to a
 * dead chip that still routes through `navigateTodoLink`.
 */
function entityLinkHtml(node: Inline, options: RenderOptions, features: MarkdownFeatures): string | null {
  const href = node.href ?? ''
  if (!options.resolveRef || !href.toLowerCase().startsWith('tiny-todo://')) return null
  const link = parseTodoUri(href)
  if (!link || !(link.taskId || link.memoId || link.project || link.skillId)) return null

  // Only auto-generated labels (bare ID / bare URI) get replaced with the
  // target title; an explicit `[label](uri)` keeps what the author wrote.
  const autolabel = !node.children && (node.text === href || /^(task|memo)_[0-9a-f]+$/.test(node.text))
  const ref = options.resolveRef(href)
  if (!ref && !autolabel) return null

  const title = node.title ? ` title="${escapeHtml(node.title)}"` : ''
  const kind = ref?.kind ?? 'task'
  const status = ref?.kind === 'task' && ref.status ? ` data-status="${ref.status}"` : ''
  const cls = `md-ref md-ref-${kind}${ref ? '' : ' md-ref-dead'}`
  const label = autolabel
    ? (ref ? escapeHtml(ref.title) : escapeHtml(options.missingRefLabel ?? '已失效引用'))
    : renderInline(node.children ?? [], features, options)
  const icon = ref
    ? refIcon(ref)
    : '<span class="md-ref-icon" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M4 8h8M8 4v8" opacity=".35"/><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" opacity=".45"/></svg></span>'
  return `<a href="${escapeHtml(href)}" class="${cls}"${status}${title} target="_blank" rel="noreferrer noopener">${icon}<span class="md-ref-label">${label}</span></a>`
}

function renderInlineNode(node: Inline, features: MarkdownFeatures, options: RenderOptions): string {
  switch (node.kind) {
    case 'text':
      return escapeHtml(features.emoji ? emojify(node.text) : node.text)
    case 'math':
      return features.math
        ? `<span class="md-math-inline">${escapeHtml(node.text)}</span>`
        : `<code>${escapeHtml(node.text)}</code>`
    case 'br':
      return '<br>\n'
    case 'code':
      return `<code>${escapeHtml(node.text)}</code>`
    case 'strong':
      return `<strong>${renderInline(node.children ?? [], features, options)}</strong>`
    case 'em':
      return `<em>${renderInline(node.children ?? [], features, options)}</em>`
    case 'del':
      return `<s>${renderInline(node.children ?? [], features, options)}</s>`
    case 'link': {
      const chip = entityLinkHtml(node, options, features)
      if (chip) return chip
      const title = node.title ? ` title="${escapeHtml(node.title)}"` : ''
      const body = node.children ? renderInline(node.children, features, options) : escapeHtml(node.text)
      return `<a href="${escapeHtml(node.href ?? '')}"${title} target="_blank" rel="noreferrer noopener">${body}</a>`
    }
    case 'image': {
      const title = node.title ? ` title="${escapeHtml(node.title)}"` : ''
      return `<img src="${escapeHtml(node.href ?? '')}" alt="${escapeHtml(node.text)}"${title}>`
    }
    default:
      return ''
  }
}

export function renderInline(
  nodes: Inline[],
  features: MarkdownFeatures = DEFAULT_FEATURES,
  options: RenderOptions = {},
): string {
  return nodes.map((node) => renderInlineNode(node, features, options)).join('')
}

/** Every heading in document order — the input `::: toc` renders from. */
export function collectHeadings(blocks: Block[]): HeadingInfo[] {
  const out: HeadingInfo[] = []
  const seen = new Map<string, number>()
  const walk = (list: Block[]) => {
    for (const block of list) {
      if (block.kind === 'heading') {
        const text = inlineText(block.inline ?? []).trim()
        const base = slugify(text)
        const count = seen.get(base) ?? 0
        seen.set(base, count + 1)
        out.push({
          level: block.level ?? 1,
          text,
          id: count === 0 ? base : `${base}-${count}`,
          span: block.span,
        })
      }
      if (block.children) walk(block.children)
    }
  }
  walk(blocks)
  return out
}

function tocHtml(block: Block, headings: HeadingInfo[]): string {
  const args = (block.text ?? '').trim().split(/\s+/).filter(Boolean)
  const range = args.find((arg) => /^\d+(?:-\d+)?$/.test(arg))
  const words = args.filter((arg) => arg !== range)
  const title = words.join(' ') || 'Contents'

  let from = 1
  let to = 6
  if (range) {
    const [a, b] = range.split('-')
    from = Number(a)
    to = b ? Number(b) : from
  }
  const list = headings.filter((heading) => heading.level >= from && heading.level <= to)
  if (!list.length) {
    return `<nav class="md-toc" data-md-skip data-args="${escapeHtml((block.text ?? '').trim())}">\n<div class="md-toc-title" data-md-skip>${escapeHtml(title)}</div>\n</nav>\n`
  }

  const base = Math.min(...list.map((heading) => heading.level))
  let out = `<nav class="md-toc" data-md-skip data-args="${escapeHtml((block.text ?? '').trim())}">\n<div class="md-toc-title" data-md-skip>${escapeHtml(title)}</div>\n<ul>\n`
  let depth = 0
  for (const heading of list) {
    const level = heading.level - base
    if (level > depth) {
      out += '<ul>\n'.repeat(level - depth)
      depth = level
    } else if (level < depth) {
      out += '</li>\n</ul>\n'.repeat(depth - level)
      depth = level
    } else if (depth >= 0) {
      out += '</li>\n'
    }
    out += `<li class="md-toc-level-${heading.level}"><a href="#${escapeHtml(heading.id)}">${escapeHtml(heading.text)}</a>`
  }
  out += '</li>\n' + '</ul>\n'.repeat(depth + 1) + '</nav>\n'
  return out
}

function listItemHtml(block: Block, options: RenderOptions): string {
  const classes: string[] = []
  if (block.task) classes.push('memo-task-item')
  if (block.task && block.checked) classes.push('memo-task-done')
  const cls = classes.length ? ` class="${classes.join(' ')}"` : ''
  const box = block.task
    ? `<input type="checkbox" class="memo-task-box" disabled${block.checked ? ' checked' : ''}> `
    : ''
  const children = renderBlocks(block.children ?? [], options)
  if (block.task && children.startsWith('<p>')) {
    // A task item is one line: the checkbox sits inside the paragraph.
    const inner = children.replace(/^<p>/, `<p>${box}`).replace(/\n$/, '')
    return `<li${cls}>${inner}</li>\n`
  }
  return `<li${cls}>${box}${children}</li>\n`
}

function tableHtml(block: Block, features: MarkdownFeatures, options: RenderOptions): string {
  const align = block.align ?? []
  const style = (index: number): string => {
    const value = align[index]
    return value ? ` style="text-align:${value}"` : ''
  }
  const head = (block.header ?? []).map((cell, index) => `<th${style(index)}>${renderInline(cell, features, options)}</th>`).join('')
  const body = (block.rows ?? [])
    .map((row) => `<tr>${row.map((cell, index) => `<td${style(index)}>${renderInline(cell, features, options)}</td>`).join('')}</tr>`)
    .join('\n')
  return `<table>\n<thead>\n<tr>${head}</tr>\n</thead>\n${body ? `<tbody>\n${body}\n</tbody>\n` : ''}</table>\n`
}

function containerHtml(block: Block, options: RenderOptions, features: MarkdownFeatures): string {
  const type = (block.variant ?? 'note').toLowerCase()
  if (type === 'toc' && features.toc) {
    return tocHtml(block, options.headings ?? [])
  }
  const title = block.text
    ? `<div class="md-container-title" data-md-skip>${escapeHtml(block.text)}</div>\n`
    : `<div class="md-container-title" data-md-skip>${escapeHtml(type)}</div>\n`
  return `<div class="md-container md-container-${escapeHtml(type)}" data-type="${escapeHtml(type)}">\n${title}${renderBlocks(block.children ?? [], options)}</div>\n`
}

function alertHtml(block: Block, options: RenderOptions): string {
  const type = (block.variant ?? 'note').toLowerCase()
  const title = ALERT_TITLES[type] ?? type
  return `<blockquote class="md-alert md-alert-${escapeHtml(type)}" data-type="${escapeHtml(type)}">\n<p class="md-alert-title" data-md-skip>${escapeHtml(title)}</p>\n${renderBlocks(block.children ?? [], options)}</blockquote>\n`
}

function codeHtml(block: Block, features: MarkdownFeatures): string {
  const lang = block.variant
  const raw = block.text ?? ''
  const isChart = lang?.toLowerCase() === 'chart'
  // A disabled feature degrades to a plain code block, never to an error.
  if (isChart && features.charts) {
    return `<div class="md-chart" data-lang="chart"><pre><code>${escapeHtml(raw)}</code></pre></div>\n`
  }
  const body = features.highlight && !isChart ? highlight(raw, lang) : escapeHtml(raw)
  const cls = lang ? ` class="language-${escapeHtml(lang)}"` : ''
  return `<pre><code${cls}>${body}\n</code></pre>\n`
}

function blockHtml(block: Block, options: RenderOptions, features: MarkdownFeatures, headings: HeadingInfo[]): string {
  switch (block.kind) {
    case 'frontmatter':
      if (!features.frontmatter) return ''
      return `<pre class="md-frontmatter" data-block="frontmatter">${escapeHtml(block.text ?? '')}</pre>\n`
    case 'heading': {
      const level = block.level ?? 1
      const heading = headings.find((item) => item.span.start === block.span.start)
      const id = heading ? ` id="${escapeHtml(heading.id)}"` : ''
      return `<h${level}${id}>${renderInline(block.inline ?? [], features, options)}</h${level}>\n`
    }
    case 'paragraph':
      return `<p>${renderInline(block.inline ?? [], features, options)}</p>\n`
    case 'hr':
      return '<hr>\n'
    case 'math':
      return features.math
        ? `<div class="md-math">${escapeHtml(block.text ?? '')}</div>\n`
        : `<pre><code class="language-math">${escapeHtml(block.text ?? '')}\n</code></pre>\n`
    case 'code':
      return codeHtml(block, features)
    case 'quote':
      return `<blockquote>\n${renderBlocks(block.children ?? [], options)}</blockquote>\n`
    case 'alert':
      return features.alerts
        ? alertHtml(block, options)
        : `<blockquote>\n${renderBlocks(block.children ?? [], options)}</blockquote>\n`
    case 'container':
      return features.containers
        ? containerHtml(block, options, features)
        : renderBlocks(block.children ?? [], options)
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul'
      const start = block.ordered && block.children?.[0]?.marker
        ? Number.parseInt(block.children[0].marker, 10)
        : 1
      const attr = block.ordered && start > 1 ? ` start="${start}"` : ''
      return `<${tag}${attr}>\n${(block.children ?? []).map((item) => listItemHtml(item, options)).join('')}</${tag}>\n`
    }
    case 'listItem':
      return listItemHtml(block, options)
    case 'table':
      return features.tables
        ? tableHtml(block, features, options)
        : `<pre><code>${escapeHtml(inlineText(block.header?.flat() ?? []))}</code></pre>\n`
    default:
      return ''
  }
}

export function renderBlocks(blocks: Block[], options: RenderOptions = {}): string {
  const features = featuresOf(options)
  const headings = options.headings ?? collectHeadings(blocks)
  const resolved = { ...options, headings }
  return blocks.map((block) => blockHtml(block, resolved, features, headings)).join('')
}

/** Plain-text excerpt used by cards and list rows. */
export function plainText(html: string, limit = 180): string {
  const text = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= limit) return text
  return `${text.slice(0, limit - 1).trimEnd()}…`
}
