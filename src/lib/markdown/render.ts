/**
 * Block tree → HTML (Nib-1). The single renderer: the memo preview, the notes
 * field, doc panels and the HTML export all come through here, so "export and
 * preview look the same" is true by construction rather than by review.
 */
import { escapeHtml } from './inline'
import type { Block, Inline } from './types'

const ALERT_TITLES: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
}

function renderInlineNode(node: Inline): string {
  switch (node.kind) {
    case 'text':
      return escapeHtml(node.text)
    case 'br':
      return '<br>\n'
    case 'code':
      return `<code>${escapeHtml(node.text)}</code>`
    case 'strong':
      return `<strong>${renderInline(node.children ?? [])}</strong>`
    case 'em':
      return `<em>${renderInline(node.children ?? [])}</em>`
    case 'del':
      return `<s>${renderInline(node.children ?? [])}</s>`
    case 'link': {
      const title = node.title ? ` title="${escapeHtml(node.title)}"` : ''
      const body = node.children ? renderInline(node.children) : escapeHtml(node.text)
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

export function renderInline(nodes: Inline[]): string {
  return nodes.map(renderInlineNode).join('')
}

function listItemHtml(block: Block): string {
  const classes: string[] = []
  if (block.task) classes.push('memo-task-item')
  if (block.task && block.checked) classes.push('memo-task-done')
  const cls = classes.length ? ` class="${classes.join(' ')}"` : ''
  const box = block.task
    ? `<input type="checkbox" class="memo-task-box" disabled${block.checked ? ' checked' : ''}> `
    : ''
  const children = renderBlocks(block.children ?? [])
  if (block.task && children.startsWith('<p>')) {
    // A task item is one line: the checkbox sits inside the paragraph.
    const inner = children.replace(/^<p>/, `<p>${box}`).replace(/\n$/, '')
    return `<li${cls}>${inner}</li>\n`
  }
  return `<li${cls}>${box}${children}</li>\n`
}

function tableHtml(block: Block): string {
  const align = block.align ?? []
  const style = (index: number): string => {
    const value = align[index]
    return value ? ` style="text-align:${value}"` : ''
  }
  const head = (block.header ?? []).map((cell, index) => `<th${style(index)}>${renderInline(cell)}</th>`).join('')
  const body = (block.rows ?? [])
    .map((row) => `<tr>${row.map((cell, index) => `<td${style(index)}>${renderInline(cell)}</td>`).join('')}</tr>`)
    .join('\n')
  return `<table>\n<thead>\n<tr>${head}</tr>\n</thead>\n${body ? `<tbody>\n${body}\n</tbody>\n` : ''}</table>\n`
}

function containerHtml(block: Block): string {
  const type = (block.variant ?? 'note').toLowerCase()
  const title = block.text
    ? `<div class="md-container-title">${escapeHtml(block.text)}</div>\n`
    : `<div class="md-container-title">${escapeHtml(type)}</div>\n`
  return `<div class="md-container md-container-${escapeHtml(type)}" data-type="${escapeHtml(type)}">\n${title}${renderBlocks(block.children ?? [])}</div>\n`
}

function alertHtml(block: Block): string {
  const type = (block.variant ?? 'note').toLowerCase()
  const title = ALERT_TITLES[type] ?? type
  return `<blockquote class="md-alert md-alert-${escapeHtml(type)}" data-type="${escapeHtml(type)}">\n<p class="md-alert-title">${escapeHtml(title)}</p>\n${renderBlocks(block.children ?? [])}</blockquote>\n`
}

function blockHtml(block: Block): string {
  switch (block.kind) {
    case 'frontmatter':
      return `<pre class="md-frontmatter">${escapeHtml(block.text ?? '')}</pre>\n`
    case 'heading':
      return `<h${block.level ?? 1}>${renderInline(block.inline ?? [])}</h${block.level ?? 1}>\n`
    case 'paragraph':
      return `<p>${renderInline(block.inline ?? [])}</p>\n`
    case 'hr':
      return '<hr>\n'
    case 'code': {
      const cls = block.variant ? ` class="language-${escapeHtml(block.variant)}"` : ''
      return `<pre><code${cls}>${escapeHtml(block.text ?? '')}\n</code></pre>\n`
    }
    case 'quote':
      return `<blockquote>\n${renderBlocks(block.children ?? [])}</blockquote>\n`
    case 'alert':
      return alertHtml(block)
    case 'container':
      return containerHtml(block)
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul'
      const start = block.ordered && block.children?.[0]?.marker
        ? Number.parseInt(block.children[0].marker, 10)
        : 1
      const attr = block.ordered && start > 1 ? ` start="${start}"` : ''
      return `<${tag}${attr}>\n${(block.children ?? []).map(listItemHtml).join('')}</${tag}>\n`
    }
    case 'listItem':
      return listItemHtml(block)
    case 'table':
      return tableHtml(block)
    default:
      return ''
  }
}

export function renderBlocks(blocks: Block[]): string {
  return blocks.map(blockHtml).join('')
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
