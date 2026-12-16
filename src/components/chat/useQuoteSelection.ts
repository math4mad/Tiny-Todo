import { useRef, useState } from 'react'
import { MAX_CHAT_QUOTE_TEXT } from '@/shared/chatQuote'
import type { ChatQuoteRef } from '@/shared/types'

/** P1 — track a text selection inside one assistant message and cite it. */
export function useQuoteSelection({
  messageId,
  enabled,
  onQuote,
}: {
  messageId: string
  enabled: boolean
  onQuote?: (quote: ChatQuoteRef) => void
}) {
  const contentRef = useRef<HTMLDivElement | null>(null)
  const [selection, setSelection] = useState<string | null>(null)

  const clearSelection = () => setSelection(null)

  const captureSelection = () => {
    if (!enabled) return
    const windowSelection = window.getSelection()
    if (!windowSelection || windowSelection.isCollapsed || windowSelection.rangeCount === 0) {
      setSelection(null)
      return
    }
    const container = contentRef.current
    const range = windowSelection.getRangeAt(0)
    if (!container || !container.contains(range.commonAncestorContainer)) return
    const text = windowSelection
      .toString()
      .replace(/[ \t]+/g, ' ')
      .trim()
      .slice(0, MAX_CHAT_QUOTE_TEXT)
    if (!text) {
      setSelection(null)
      return
    }
    setSelection(text)
  }

  const applyQuote = () => {
    if (!selection || !onQuote) return
    onQuote({ messageId, text: selection })
    setSelection(null)
    window.getSelection()?.removeAllRanges()
  }

  return { contentRef, selection, captureSelection, clearSelection, applyQuote }
}
