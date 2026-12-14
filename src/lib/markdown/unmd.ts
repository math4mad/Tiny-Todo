/**
 * Reverse serialization (Nib-3): rendered HTML → Markdown.
 *
 * The editable preview cannot hand React a new HTML string on every keystroke
 * and keep the caret, so editing is closed over the DOM instead: read the
 * block elements that are on screen, write them back as Markdown, and let the
 * normal parse → render round trip take over from there.
 *
 * The converter works on a tiny DOM-shaped model (`MdNode`) rather than on
 * `Element`s, so the rules are testable without a browser and the component
 * only has to build the model once.
 */

export interface MdNode {
  /** uppercase tag name, or undefined for a text node */
  tag?: string
  text?: string
  class?: string
  href?: string
  src?: string
  alt?: string
  title?: string
  lang?: string
  align?: string
  type?: string
  start?: string
  checked?: boolean
  blockKind?: string
  args?: string
  blockStart?: number
  blockEnd?: number
  children?: MdNode[]
}

const ESCAPE = /([\\`*_[\]~])/g

function escapeText(text: string): string {
  return text.replace(ESCAPE, '\\$1')
}

/** A paragraph that starts like a heading/list/quote must not become one. */
function escapeLineStart(line: string): string {
  return line.replace(/^(\s*)([#>+-])(\s)/, '$1\\$2$3').replace(/^(\s*)(\d+)([.)])(\s)/, '$1$2\\$3$4')
}

function fenceFor(text: string): string {
  let fence = '```'
  while (text.includes(fence)) fence += '`'
  return fence
}

function classes(node: MdNode): string[] {
  return (node.class ?? '').split(/\s+/).filter(Boolean)
}

function hasClass(node: MdNode, name: string): boolean {
  return classes(node).includes(name)
}

function inline(nodes: MdNode[]): string {
  let out = ''
  for (const node of nodes) {
    if (!node.tag) {
      out += escapeText(node.text ?? '')
      continue
    }
    switch (node.tag) {
      case 'BR':
        out += '\n'
        break
      case 'CODE': {
        const text = plainText(node)
        const fence = text.includes('`') ? '``' : '`'
        out += `${fence}${text}${fence}`
        break
      }
      case 'STRONG':
      case 'B':
        out += `**${inline(node.children ?? [])}**`
        break
      case 'EM':
      case 'I':
        out += `*${inline(node.children ?? [])}*`
        break
      case 'S':
      case 'DEL':
      case 'STRIKE':
        out += `~~${inline(node.children ?? [])}~~`
        break
      case 'A':
        out += `[${inline(node.children ?? [])}](${node.href ?? ''})`
        break
      case 'IMG':
        out += `![${node.alt ?? ''}](${node.src ?? ''})`
        break
      case 'INPUT':
        break
      default:
        out += inline(node.children ?? [])
    }
  }
  return out
}

function plainText(node: MdNode): string {
  if (!node.tag) return node.text ?? ''
  return (node.children ?? []).map(plainText).join('')
}

function listItem(node: MdNode, index: number, ordered: boolean): string {
  const task = hasClass(node, 'memo-task-item') || (node.children ?? []).some((child) => child.tag === 'INPUT')
  const checked = hasClass(node, 'memo-task-done') || (node.children ?? []).some((child) => child.tag === 'INPUT' && child.checked)
  const marker = task ? `- [${checked ? 'x' : ' '}] ` : ordered ? `${index + 1}. ` : '- '
  const body = blocks(node.children ?? []).trimEnd()
  const lines = body.split('\n')
  const pad = ' '.repeat(marker.length)
  return `${marker}${lines[0] ?? ''}${lines.length > 1 ? `\n${lines.slice(1).map((line) => `${pad}${line}`).join('\n')}` : ''}`
}

function table(node: MdNode): string {
  const rows: MdNode[] = []
  const collect = (parent: MdNode) => {
    for (const child of parent.children ?? []) {
      if (child.tag === 'TR') rows.push(child)
      else collect(child)
    }
  }
  collect(node)
  if (!rows.length) return ''
  const cellsOf = (row: MdNode): MdNode[] => (row.children ?? []).filter((cell) => cell.tag === 'TH' || cell.tag === 'TD')
  const header = cellsOf(rows[0])
  const align = (cell: MdNode): string => {
    const value = cell.align ?? ''
    if (value === 'center') return ':---:'
    if (value === 'right') return '---:'
    if (value === 'left') return ':---'
    return '---'
  }
  const line = (cells: MdNode[]): string =>
    `| ${cells.map((cell) => inline(cell.children ?? []).replace(/\|/g, '\\|')).join(' | ')} |`
  const out = [line(header), `| ${header.map(align).join(' | ')} |`]
  for (const row of rows.slice(1)) out.push(line(cellsOf(row)))
  return out.join('\n')
}

function blocks(nodes: MdNode[]): string {
  const out: string[] = []
  const push = (text: string) => {
    if (text.trim() !== '') out.push(text)
  }

  for (const node of nodes) {
    if (!node.tag) {
      const text = (node.text ?? '').trim()
      if (text) push(escapeLineStart(escapeText(text)))
      continue
    }
    if (node.blockKind === 'html') continue

    switch (node.tag) {
      case 'H1':
      case 'H2':
      case 'H3':
      case 'H4':
      case 'H5':
      case 'H6':
        push(`${'#'.repeat(Number(node.tag[1]))} ${inline(node.children ?? []).trim()}`)
        break
      case 'P':
        push(escapeLineStart(inline(node.children ?? [])).trimEnd())
        break
      case 'HR':
        push('---')
        break
      case 'PRE': {
        if (hasClass(node, 'md-frontmatter')) {
          push(`---\n${plainText(node).replace(/\n$/, '')}\n---`)
          break
        }
        const code = (node.children ?? []).find((child) => child.tag === 'CODE')
        const lang = code?.lang ?? ''
        const text = plainText(code ?? node)
        const fence = fenceFor(text)
        push(`${fence}${lang}\n${text.replace(/\n$/, '')}\n${fence}`)
        break
      }
      case 'BLOCKQUOTE': {
        const inner = blocks(node.children ?? [])
        if (hasClass(node, 'md-alert')) {
          const type = (node.type ?? 'note').toUpperCase()
          const lines = inner.split('\n').filter((line) => line.trim() !== '')
          const bodyLines = lines.filter((line) => !line.replace(/^\*\*|\*\*$/g, '').match(/^(note|tip|important|warning|caution)$/i))
          push([`> [!${type}]`, ...bodyLines.map((line) => `> ${line}`)].join('\n'))
        } else {
          push(inner.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n'))
        }
        break
      }
      case 'UL':
      case 'OL':
        push(
          (node.children ?? [])
            .filter((item) => item.tag === 'LI')
            .map((item, index) => listItem(item, index, node.tag === 'OL'))
            .join('\n'),
        )
        break
      case 'TABLE':
        push(table(node))
        break
      case 'DIV': {
        if (hasClass(node, 'md-toc')) {
          const args = (node.args ?? '').trim()
          push([`::: toc${args ? ` ${args}` : ''}`, ':::'].join('\n'))
          break
        }
        if (hasClass(node, 'md-container')) {
          const type = node.type ?? 'note'
          const title = (node.children ?? []).find((child) => hasClass(child, 'md-container-title'))
          const label = title ? plainText(title).trim() : ''
          const args = label && label.toLowerCase() !== type.toLowerCase() ? ` ${label}` : ''
          const rest = blocks((node.children ?? []).filter((child) => child !== title))
          push([`::: ${type}${args}`, rest, ':::'].filter((part) => part !== '').join('\n'))
          break
        }
        // Unknown wrappers (the browser's own Enter handling uses DIVs).
        push(blocks(node.children ?? []))
        break
      }
      default:
        push(blocks(node.children ?? []))
    }
  }

  return out.join('\n\n')
}

/** Rendered block elements → Markdown source. */
export function unmd(nodes: MdNode[]): string {
  const text = blocks(nodes)
  return text ? `${text}\n` : ''
}
