import { describe, expect, it } from 'vitest'
import { anchorFor, targetScroll, sourceBlockBoxes } from '../src/lib/markdown/scrollAnchor'

const source = [{ top: 0, height: 40 }, { top: 40, height: 400 }, { top: 440, height: 40 }]
const preview = [{ top: 0, height: 80 }, { top: 80, height: 800 }, { top: 880, height: 80 }]

describe('block-anchored scroll sync (Nib-5)', () => {
  it('picks the block at the top of the viewport', () => {
    expect(anchorFor(source, 0)).toEqual({ index: 0, fraction: 0 })
    expect(anchorFor(source, 60)).toEqual({ index: 1, fraction: 0.05 })
  })

  it('maps the same block to the other pane, not the same percentage', () => {
    const anchor = anchorFor(source, 60)
    expect(targetScroll(preview, anchor)).toBeCloseTo(120)
  })

  it('degrades to a ratio inside a block taller than the viewport', () => {
    const inside = anchorFor(source, 200)
    expect(inside.index).toBe(1)
    expect(inside.fraction).toBeCloseTo(0.4)
    expect(targetScroll(preview, inside)).toBeCloseTo(400)
  })

  it('lands on the next block without drift after a tall one', () => {
    const bottom = anchorFor(source, 440)
    expect(bottom.index).toBe(2)
    expect(targetScroll(preview, bottom)).toBeCloseTo(880)
  })

  it('handles empty documents', () => {
    expect(anchorFor([], 0)).toEqual({ index: -1, fraction: 0 })
    expect(targetScroll([], { index: -1, fraction: 0 }, 300)).toBe(0)
  })

  it('derives source block tops from line numbers', () => {
    const body = '# a\n\npara\n\n- one'
    const boxes = sourceBlockBoxes(
      [{ span: { start: 0 } }, { span: { start: 5 } }, { span: { start: 13 } }],
      body,
      20,
      8,
      400,
    )
    expect(boxes[0].top).toBe(8)
    expect(boxes[1].top).toBe(48)
    expect(boxes[2].top).toBe(88)
  })
})
