/**
 * Two-way selection for the memo panes (Nib-4).
 *
 * The block tree is rebuilt whenever the body changes, so a source offset is
 * never stale: nothing is patched after the fact. A source selection becomes
 * block hits for the preview; a preview selection becomes a source range and
 * a scroll position in the textarea.
 */
import { useMemo, useState } from 'react'
import { markdown } from '@/lib/markdown'
import {
  renderedOffsetToSource,
  sourceSelectionHits,
  type BlockHit,
} from '@/lib/markdown/locate'

export function useMemoSelection({
  body,
  textareaRef,
}: {
  body: string
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
}) {
  const blocks = useMemo(() => markdown.parse(body), [body])
  const [hits, setHits] = useState<BlockHit[]>([])

  const onSourceSelect = () => {
    const element = textareaRef.current
    if (!element) return
    const { selectionStart, selectionEnd } = element
    if (selectionStart === selectionEnd) {
      setHits((current) => (current.length ? [] : current))
      return
    }
    setHits(sourceSelectionHits(blocks, body, selectionStart, selectionEnd))
  }

  /**
   * A selection made in the preview: jump the source pane to the same text.
   * Nothing here is collapsed or hidden — the renderer always shows front
   * matter and containers — so there is no block to expand first.
   */
  const onRenderedSelect = (hit: BlockHit | null) => {
    if (!hit) return
    const block = blocks[hit.block]
    const element = textareaRef.current
    if (!block || !element) return
    const start = renderedOffsetToSource(block, body, hit.from)
    const end = renderedOffsetToSource(block, body, hit.to)
    if (start === null || end === null) return
    element.setSelectionRange(start, Math.max(start, end))
    const line = body.slice(0, start).split('\n').length - 1
    const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 22
    element.scrollTop = Math.max(0, line * lineHeight - element.clientHeight / 2)
  }

  return { blocks, hits, onSourceSelect, onRenderedSelect, clearHits: () => setHits([]) }
}
