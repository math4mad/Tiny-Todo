/**
 * The preview pane (Nib-3).
 *
 * It owns one div whose innerHTML the renderer produced. When the editable
 * switch is on, typing lands in that DOM, and half a second of quiet turns the
 * block elements back into Markdown through `unmd()`. The source textarea is
 * the single write channel — this component never saves anything itself.
 *
 * Re-rendering replaces the DOM, so the caret is captured as (block index,
 * character offset) before and restored after; that is what makes typing
 * through a re-render feel continuous.
 */
import { useEffect, useLayoutEffect, useRef } from 'react'
import { nodesFromDom } from '@/lib/markdown/dom'
import { applyHighlights, selectionOffsets } from '@/lib/markdown/domRange'
import type { BlockHit } from '@/lib/markdown/locate'
import { unmd } from '@/lib/markdown/unmd'

interface Caret {
  block: number
  offset: number
}

function topLevelOf(root: HTMLElement, node: Node): HTMLElement | null {
  let current: Node | null = node
  while (current && current.parentNode !== root) current = current.parentNode
  return current instanceof HTMLElement ? current : null
}

function captureCaret(root: HTMLElement): Caret | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer)) return null
  const top = topLevelOf(root, range.startContainer)
  if (!top) return null
  const block = Array.from(root.children).indexOf(top)
  if (block < 0) return null
  const before = range.cloneRange()
  before.selectNodeContents(top)
  before.setEnd(range.startContainer, range.startOffset)
  return { block, offset: before.toString().length }
}

function restoreCaret(root: HTMLElement, caret: Caret): void {
  const top = root.children[Math.min(caret.block, root.children.length - 1)]
  if (!top) return
  const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT)
  let remaining = caret.offset
  let target: Node = top
  let offset = 0
  let node = walker.nextNode()
  while (node) {
    const length = node.nodeValue?.length ?? 0
    if (remaining <= length) {
      target = node
      offset = remaining
      break
    }
    remaining -= length
    node = walker.nextNode()
  }
  const range = document.createRange()
  try {
    range.setStart(target, offset)
    range.collapse(true)
  } catch {
    return
  }
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

export function MemoPreview({
  html,
  body,
  editable,
  hits,
  onMarkdown,
  onLink,
  onSelect,
}: {
  html: string
  /** the markdown the html was rendered from — the write-back comparison */
  body: string
  editable: boolean
  /** the source selection, as ranges inside each block's rendered text */
  hits: BlockHit[]
  onMarkdown: (next: string) => void
  onLink: (event: React.MouseEvent<HTMLDivElement>) => void
  onSelect: (hit: BlockHit | null) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const applied = useRef('')
  const timer = useRef<number | null>(null)
  const latest = useRef({ body, onMarkdown, hits, onSelect })

  useEffect(() => {
    latest.current = { body, onMarkdown, hits, onSelect }
  }, [body, onMarkdown, hits, onSelect])

  useLayoutEffect(() => {
    const element = ref.current
    if (!element || applied.current === html) return
    const caret = element.contains(document.activeElement) ? captureCaret(element) : null
    element.innerHTML = html
    applied.current = html
    if (caret) restoreCaret(element, caret)
  }, [html])

  useEffect(() => {
    const element = ref.current
    if (element) element.setAttribute('contenteditable', editable ? 'true' : 'false')
  }, [editable])

  useLayoutEffect(() => {
    const element = ref.current
    if (element) applyHighlights(element, hits)
  }, [hits, html])

  // Selecting in the preview is the other direction of Nib-4: report the
  // rendered offsets, the editor maps them back to source positions.
  useEffect(() => {
    const onSelectionChange = () => {
      const element = ref.current
      if (!element) return
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed) return
      if (!element.contains(selection.anchorNode) || !element.contains(selection.focusNode)) return
      const hit = selectionOffsets(element)
      latest.current.onSelect(hit)
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [])

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current)
  }, [])

  // The debounce keeps a keystroke from re-parsing a long memo; 500ms is the
  // number Nib uses and the one the proposal picked.
  const scheduleSerialization = () => {
    if (!editable) return
    const element = ref.current
    if (!element) return
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      timer.current = null
      const next = unmd(nodesFromDom(element))
      if (next.trim() === latest.current.body.trim()) return
      latest.current.onMarkdown(next)
    }, 500)
  }

  const onPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    if (!editable) return
    event.preventDefault()
    const text = event.clipboardData.getData('text/plain')
    document.execCommand('insertText', false, text)
  }

  return (
    <div
      ref={ref}
      className="memo-prose min-h-full outline-none"
      spellCheck={editable}
      onInput={scheduleSerialization}
      onBlur={scheduleSerialization}
      onPaste={onPaste}
      onClick={onLink}
    />
  )
}
