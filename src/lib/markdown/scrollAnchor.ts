/**
 * Block-anchored scroll sync (Nib-5).
 *
 * Percentage sync drifts the moment the two panes disagree about height — a
 * 200-line code block or a large image is enough. So both panes expose the top
 * and height of every top-level block, and scrolling maps "the block at the top
 * of the viewport, plus how far into it we are" instead of a ratio of the whole
 * document.
 *
 * A block taller than the viewport owns the whole screen, so it cannot be an
 * alignment anchor: the mapping inside it degrades to a ratio of the block,
 * which is the only sane mapping left (and keeps scrolling monotonic).
 */
export interface BlockBox {
  top: number
  height: number
}

export interface Anchor {
  index: number
  fraction: number
}

/** The block at the top of the viewport and the fraction scrolled into it. */
export function anchorFor(boxes: BlockBox[], scrollTop: number): Anchor {
  if (!boxes.length) return { index: -1, fraction: 0 }
  let index = 0
  for (let i = 0; i < boxes.length; i += 1) {
    if (boxes[i].top <= scrollTop + 1) index = i
    else break
  }
  const box = boxes[index]
  if (!box || box.height <= 0) return { index, fraction: 0 }
  return { index, fraction: clamp((scrollTop - box.top) / box.height) }
}

/** Where the matching block sits in the other pane. */
export function targetScroll(boxes: BlockBox[], anchor: Anchor): number {
  const box = boxes[anchor.index]
  if (!box) return 0
  // Same fraction inside the block: exact for a short block, a ratio for a tall
  // one (Nib-5's "super tall blocks degrade to intra-block ratio").
  return Math.max(0, box.top + clamp(anchor.fraction) * box.height)
}

function clamp(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
}

/** Source-pane block tops, from line numbers — a textarea has no block nodes. */
export function sourceBlockBoxes(
  blocks: { span: { start: number } }[],
  body: string,
  lineHeight: number,
  paddingTop: number,
  contentHeight: number,
): BlockBox[] {
  return blocks.map((block, index) => {
    const top = paddingTop + countLines(body, block.span.start) * lineHeight
    const next = blocks[index + 1]
    const nextTop = next
      ? paddingTop + countLines(body, next.span.start) * lineHeight
      : paddingTop + countLines(body, body.length) * lineHeight
    return { top, height: Math.max(lineHeight, nextTop - top) }
  }).map((box) => ({ ...box, height: Math.min(box.height, Math.max(contentHeight, lineHeight)) }))
}

function countLines(text: string, offset: number): number {
  let lines = 0
  for (let i = 0; i < offset && i < text.length; i += 1) {
    if (text[i] === '\n') lines += 1
  }
  return lines
}
