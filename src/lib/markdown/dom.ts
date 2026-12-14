/**
 * Live DOM → `MdNode` (Nib-3). Only what the editable preview needs: the block
 * elements the renderer emits, their links, code language, table alignment and
 * the container type. Everything else is text.
 */
import type { MdNode } from './unmd'

export function nodeFromElement(element: Element): MdNode {
  const tag = element.tagName.toUpperCase()
  const node: MdNode = { tag }
  const className = element.getAttribute('class') ?? ''
  if (className) node.class = className

  if (tag === 'A') {
    node.href = element.getAttribute('href') ?? ''
    node.title = element.getAttribute('title') ?? undefined
  } else if (tag === 'IMG') {
    node.src = element.getAttribute('src') ?? ''
    node.alt = element.getAttribute('alt') ?? ''
    node.title = element.getAttribute('title') ?? undefined
  } else if (tag === 'INPUT') {
    node.checked = (element as HTMLInputElement).checked
  } else if (tag === 'TD' || tag === 'TH') {
    const align = (element as HTMLElement).style.textAlign
    if (align) node.align = align
  } else if (tag === 'CODE') {
    const lang = /(?:^|\s)language-([\w+-]+)/.exec(className)
    if (lang) node.lang = lang[1]
  }

  if (tag === 'DIV' || tag === 'NAV') {
    const type = element.getAttribute('data-type')
    if (type) node.type = type
    const args = element.getAttribute('data-args')
    if (args !== null) node.args = args
  }

  node.children = childNodesOf(element)
  return node
}

function childNodesOf(element: Element): MdNode[] {
  const out: MdNode[] = []
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      out.push({ text: child.nodeValue ?? '' })
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      out.push(nodeFromElement(child as Element))
    }
  }
  return out
}

/** The preview's top-level block elements, as the model unmd() expects. */
export function nodesFromDom(root: Element): MdNode[] {
  return Array.from(root.children).map((element) => nodeFromElement(element))
}
