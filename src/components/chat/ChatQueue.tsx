import { ListTodo, Pencil, X } from 'lucide-react'
import type { QueuedChatItem } from '@/shared/chatQueue'
import { useT } from '@/i18n'

/** P1 — queued messages shown while the current turn is running. */
export function ChatQueue({
  items,
  onRemove,
  onEdit,
}: {
  items: QueuedChatItem[]
  onRemove: (id: string) => void
  onEdit: (item: QueuedChatItem) => void
}) {
  const { t } = useT()
  if (items.length === 0) return null
  return (
    <div data-chat-queue className="mb-1.5 rounded-lg border border-line bg-panel/70 px-2 py-1.5">
      <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
        <ListTodo className="size-3" /> {t('chat.queuedCount', { n: items.length })}
        <span className="font-normal normal-case tracking-normal text-muted/70">
          {t('chat.queueHint')}
        </span>
      </div>
      <div className="space-y-0.5">
        {items.map((item) => (
          <div
            key={item.id}
            data-chat-queue-item={item.id}
            className="flex items-center gap-1.5 rounded bg-hover/45 px-1.5 py-1 text-[11.5px]"
          >
            <span className="min-w-0 flex-1 truncate text-soft">{item.text || t('chat.queuedAttachments')}</span>
            <button
              type="button"
              onClick={() => onEdit(item)}
              title={t('chat.queueEdit')}
              aria-label={t('chat.queueEdit')}
              className="rounded p-0.5 text-muted transition-colors hover:bg-hover hover:text-fg"
            >
              <Pencil className="size-2.5" />
            </button>
            <button
              type="button"
              onClick={() => onRemove(item.id)}
              title={t('chat.queueRemove')}
              aria-label={t('chat.queueRemove')}
              className="rounded p-0.5 text-muted transition-colors hover:bg-hover hover:text-fg"
            >
              <X className="size-2.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
