import { FileText, Paperclip, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatAttachmentSize } from '@/shared/chatAttachments'
import type { ChatAttachment } from '@/shared/types'
import { useT } from '@/i18n'

/** P1 — attachment chips under the composer / message bubble. */
export function ChatAttachmentChips({
  attachments,
  onRemove,
  align = 'start',
  className,
}: {
  attachments: readonly ChatAttachment[] | undefined
  onRemove?: (attachment: ChatAttachment) => void
  align?: 'start' | 'end'
  className?: string
}) {
  const { t } = useT()
  if (!attachments || attachments.length === 0) return null
  return (
    <div
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-1',
        align === 'end' && 'justify-end',
        className,
      )}
    >
      {attachments.map((attachment) => {
        const Icon = attachment.kind === 'text' ? FileText : Paperclip
        return (
          <span
            key={attachment.id}
            data-chat-attachment-chip={attachment.kind}
            title={attachment.name}
            className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-panel/80 pl-1.5 pr-0.5 text-[10.5px] leading-[18px] text-soft"
          >
            <Icon className="size-2.5 shrink-0 text-muted" />
            <span className="max-w-[160px] truncate font-medium">{attachment.name}</span>
            <span className="shrink-0 text-[9.5px] text-muted">
              {formatAttachmentSize(attachment.size)}
            </span>
            {onRemove ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onRemove(attachment)
                }}
                title={t('chat.removeAttachment')}
                aria-label={t('chat.removeAttachment')}
                className="ml-0.5 grid size-[18px] shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-fg"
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
