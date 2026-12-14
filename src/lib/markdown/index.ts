/**
 * Markdown for the app (Nib-1) — one parse, one render.
 *
 * Docs come from memos, notes, project files and agents, so raw HTML is always
 * shown as text. The block tree keeps source offsets, which the preview uses
 * for the editable preview (Nib-3) and the two-way selection (Nib-4).
 */
import { parseMarkdown } from './parse'
import { plainText, renderBlocks } from './render'
import type { Block } from './types'

export interface MarkdownRenderer {
  render: (source: string) => string
  /** Plain text excerpt, for cards and list rows. */
  plain: (source: string, limit?: number) => string
  parse: (source: string) => Block[]
  blocks: (blocks: Block[]) => string
}

export function createMarkdown(): MarkdownRenderer {
  return {
    render: (source) => renderBlocks(parseMarkdown(source)),
    plain: (source, limit = 180) => plainText(renderBlocks(parseMarkdown(source)), limit),
    parse: (source) => parseMarkdown(source),
    blocks: (blocks) => renderBlocks(blocks),
  }
}

export const markdown = createMarkdown()

export { parseMarkdown } from './parse'
export { escapeHtml, inlineText, parseInline, textRanges } from './inline'
export { renderBlocks, renderInline, plainText } from './render'
export type { Align, Block, BlockKind, Inline, InlineKind, Span, TextRange } from './types'
