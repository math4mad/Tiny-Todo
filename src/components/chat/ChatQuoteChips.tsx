import { useRef, useState } from 'react'
import { MessageSquareQuote, Pencil, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { chatQuoteKey } from '@/shared/chatQuote'
import type { ChatQuoteRef } from '@/shared/types'
import { useT } from '@/i18n'

function findMessageElement(messageId: string): HTMLElement | null {
  const safe = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(messageId) : messageId.replace(/"/g, '\\"')
  return document.querySelector<HTMLElement>(`[data-chat-message-id="${safe}"]`)
}

/**
 * P1 — quote chips for the composer (editable/removable) and message bubbles
 * (read-only, click to jump back to the quoted reply).
 */
export function ChatQuoteChips({
  quotes,
  onRemove,
  onUpdateComment,
  align = 'start',
  className,
}: {
  quotes: readonly ChatQuoteRef[] | undefined
  onRemove?: (quote: ChatQuoteRef) => void
  onUpdateComment?: (quote: ChatQuoteRef, comment: string) => void
  align?: 'start' | 'end'
  className?: string
}) {
  const { t } = useT()
  const [editing, setEditing] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const cancelledRef = useRef(false)
  if (!quotes || quotes.length === 0) return null
  const jump = (quote: ChatQuoteRef) => {
    const element = findMessageElement(quote.messageId)
    if (!element) return
    element.scrollIntoView({ behavior: 'smooth', block: 'center' })
    element.animate(
      [
        { backgroundColor: 'color-mix(in oklab, var(--accent) 16%, transparent)' },
        { backgroundColor: 'transparent' },
      ],
      { duration: 900, easing: 'ease-out' },
    )
  }
  const startEdit = (quote: ChatQuoteRef) => {
    cancelledRef.current = false
    setEditing(chatQuoteKey(quote))
    setComment(quote.comment ?? '')
  }
  const commit = (quote: ChatQuoteRef) => {
    if (!cancelledRef.current) onUpdateComment?.(quote, comment.trim())
    cancelledRef.current = false
    setEditing(null)
  }
  return (
    <div
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-1',
        align === 'end' && 'justify-end',
        className,
      )}
    >
      {quotes.map((quote) => {
        const key = chatQuoteKey(quote)
        const editingThis = editing === key
        return (
          <span
            key={key}
            data-chat-quote-chip
            className="inline-flex max-w-full items-center gap-1 rounded-md border border-line bg-hover/50 px-1.5 py-0.5 text-[10px] leading-[16px] text-soft"
          >
            {editingThis ? (
              <input
                autoFocus
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                onBlur={() => commit(quote)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    commit(quote)
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    cancelledRef.current = true
                    setEditing(null)
                  }
                }}
                placeholder={t('chat.quoteCommentPlaceholder')}
                className="h-5 w-36 min-w-0 rounded border border-line bg-panel px-1 text-[10px] outline-none focus:border-accent/50"
              />
            ) : (
              <>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation()
                    jump(quote)
                  }}
                  title={quote.text}
                  className="flex min-w-0 max-w-[220px] items-center gap-1 rounded text-left transition-colors hover:text-fg"
                >
                  <MessageSquareQuote className="size-2.5 shrink-0 text-accent/80" />
                  <span className="truncate">“{quote.text}”</span>
                </button>
                {quote.comment ? (
                  <span className="max-w-[120px] truncate text-[10px] text-muted">· {quote.comment}</span>
                ) : null}
                {onUpdateComment ? (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      startEdit(quote)
                    }}
                    title={t('chat.quoteComment')}
                    aria-label={t('chat.quoteComment')}
                    className="rounded p-0.5 text-muted transition-colors hover:bg-hover hover:text-fg"
                  >
                    <Pencil className="size-2.5" />
                  </button>
                ) : null}
              </>
            )}
            {onRemove ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onRemove(quote)
                }}
                title={t('chat.removeQuote')}
                aria-label={t('chat.removeQuote')}
                className="rounded p-0.5 text-muted transition-colors hover:bg-hover hover:text-fg"
              >
                <X className="size-2.5" />
              </button>
            ) : null}
          </span>
        )
      })}
    </div>
  )
}
