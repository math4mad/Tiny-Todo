/**
 * Keep the source and preview panes on the same block (Nib-5).
 *
 * Scroll events from one pane move the other by block anchor, never by overall
 * percentage. The lock window after a programmatic scroll swallows the echo the
 * move itself produces, which is what stops the two panes from fighting.
 */
import { useEffect } from 'react'
import { anchorFor, sourceBlockBoxes, targetScroll, type BlockBox } from '@/lib/markdown/scrollAnchor'
import type { Block } from '@/lib/markdown'

const LOCK_MS = 140

export function useScrollAnchor({
  enabled,
  body,
  blocks,
  textareaRef,
  previewRef,
}: {
  enabled: boolean
  body: string
  blocks: Block[]
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  previewRef: React.RefObject<HTMLDivElement | null>
}): void {
  useEffect(() => {
    if (!enabled) return
    const textarea = textareaRef.current
    const preview = previewRef.current
    if (!textarea || !preview) return
    let lockUntil = 0

    const sourceBoxes = (): BlockBox[] => {
      const style = getComputedStyle(textarea)
      const lineHeight = Number.parseFloat(style.lineHeight) || 22
      const paddingTop = Number.parseFloat(style.paddingTop) || 0
      return sourceBlockBoxes(blocks, body, lineHeight, paddingTop, textarea.scrollHeight)
    }

    const previewBoxes = (): BlockBox[] => {
      const origin = preview.getBoundingClientRect().top
      return Array.from(preview.children).map((child) => {
        const rect = child.getBoundingClientRect()
        return { top: rect.top - origin + preview.scrollTop, height: rect.height }
      })
    }

    const locked = () => Date.now() < lockUntil

    const onSourceScroll = () => {
      if (locked()) return
      const anchor = anchorFor(sourceBoxes(), textarea.scrollTop)
      if (anchor.index < 0) return
      const target = targetScroll(previewBoxes(), anchor)
      lockUntil = Date.now() + LOCK_MS
      preview.scrollTop = target
    }

    const onPreviewScroll = () => {
      if (locked()) return
      const anchor = anchorFor(previewBoxes(), preview.scrollTop)
      if (anchor.index < 0) return
      const target = targetScroll(sourceBoxes(), anchor)
      lockUntil = Date.now() + LOCK_MS
      textarea.scrollTop = target
    }

    textarea.addEventListener('scroll', onSourceScroll, { passive: true })
    preview.addEventListener('scroll', onPreviewScroll, { passive: true })
    return () => {
      textarea.removeEventListener('scroll', onSourceScroll)
      preview.removeEventListener('scroll', onPreviewScroll)
    }
  }, [enabled, body, blocks, textareaRef, previewRef])
}
