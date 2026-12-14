/**
 * DOM side of the two-way selection (Nib-4): text-node walking that knows which
 * parts of a rendered block are generated (titles, the TOC) and must not count
 * toward the source mapping.
 */
import type { BlockHit } from './locate'

const SKIP = '[data-md-skip]'

function textNodesOf(root: Element): Text[] {
  const nodes: Text[] = []
  const walk = (element: Element) => {
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        nodes.push(child as Text)
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as Element
        if (el.matches(SKIP) || el.closest(SKIP)) continue
        walk(el)
      }
    }
  }
  walk(root)
  return nodes
}

/** Text offset of a DOM boundary inside `element`, skipping generated text. */
function offsetOf(element: Element, container: Node, offset: number): number {
  let total = 0
  for (const node of textNodesOf(element)) {
    if (node === container) return total + offset
    const relation = node.compareDocumentPosition(container)
    if (relation & Node.DOCUMENT_POSITION_FOLLOWING) total += node.nodeValue?.length ?? 0
    else break
  }
  return total
}

/** The DOM range for `[from, to)` of a block's rendered text. */
export function rangeForBlock(root: Element, hit: BlockHit): Range | null {
  const element = root.children[hit.block]
  if (!element) return null
  const nodes = textNodesOf(element)
  let cursor = 0
  let startNode: Text | null = null
  let startOffset = 0
  let endNode: Text | null = null
  let endOffset = 0
  for (const node of nodes) {
    const length = node.nodeValue?.length ?? 0
    if (!startNode && hit.from <= cursor + length) {
      startNode = node
      startOffset = Math.max(0, hit.from - cursor)
    }
    if (!endNode && hit.to <= cursor + length) {
      endNode = node
      endOffset = Math.max(0, hit.to - cursor)
      break
    }
    cursor += length
  }
  if (!startNode) {
    if (!nodes.length) return null
    startNode = nodes[nodes.length - 1]
    startOffset = startNode.nodeValue?.length ?? 0
  }
  if (!endNode) {
    endNode = startNode
    endOffset = startNode.nodeValue?.length ?? 0
  }
  const range = document.createRange()
  try {
    range.setStart(startNode, startOffset)
    range.setEnd(endNode, endOffset)
  } catch {
    return null
  }
  return range
}

/** The block index and rendered text offsets of the current selection. */
export function selectionOffsets(root: Element): BlockHit | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null

  let block = -1
  let node: Node | null = range.startContainer
  while (node && node.parentNode !== root) {
    node = node.parentNode
  }
  if (node instanceof HTMLElement) block = Array.from(root.children).indexOf(node)
  if (block < 0) return null

  const start = offsetOf(node as Element, range.startContainer, range.startOffset)
  const end = offsetOf(node as Element, range.endContainer, range.endOffset)
  return { block, from: Math.min(start, end), to: Math.max(start, end) }
}

/**
 * Paint the source selection inside the preview with the CSS Custom Highlight
 * API — no DOM mutation, so the editable preview keeps its caret.
 */
export function applyHighlights(root: Element, hits: BlockHit[]): void {
  const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
  const HighlightCtor = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight
  if (!registry || !HighlightCtor) return
  const ranges = hits.map((hit) => rangeForBlock(root, hit)).filter((range): range is Range => Boolean(range))
  if (!ranges.length) {
    registry.delete('md-source-selection')
    return
  }
  registry.set('md-source-selection', new HighlightCtor(...ranges))
}
