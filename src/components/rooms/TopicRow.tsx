import { CheckCircle2, Circle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppSelector } from '@/store/hooks'
import { selectRoomPosts } from '@/store/selectors'
import { formatDateTime } from '@/shared/dates'
import type { Lang, TranslateFn } from '@/i18n'
import type { RoomTopic } from '@/shared/types'

export function TopicRow({
  topic,
  active,
  lang,
  t,
  onSelect,
}: {
  topic: RoomTopic
  active: boolean
  lang: Lang
  t: TranslateFn
  onSelect: () => void
}) {
  const posts = useAppSelector((state) => selectRoomPosts(state, topic.id))
  const replies = Math.max(0, posts.length - 1)
  const resolved = topic.status === 'resolved'
  const request = topic.kind === 'request'

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'w-full rounded-lg border px-2.5 py-2 text-left transition-colors',
        active ? 'border-accent/30 bg-accent-soft' : 'border-transparent hover:bg-hover',
      )}
    >
      <div className="flex items-center gap-1.5">
        <span
          className={cn(
            'shrink-0 rounded px-1 py-0.5 text-[9.5px] font-semibold',
            request ? 'bg-danger/10 text-danger' : 'bg-accent-soft text-accent',
          )}
        >
          {request ? t('rooms.request') : t('rooms.note')}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
          {topic.title || t('rooms.untitled')}
        </span>
        {resolved ? (
          <CheckCircle2 className="size-3.5 shrink-0 text-success" />
        ) : (
          <Circle className="size-3 shrink-0 text-muted/50" />
        )}
      </div>
      <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted">
        <span className={resolved ? 'text-success' : undefined}>
          {resolved ? t('rooms.resolved') : t('rooms.open')}
        </span>
        <span className="text-muted/40">·</span>
        <span>{t('rooms.replies', { n: replies })}</span>
        <span className="ml-auto shrink-0 tabular-nums text-muted/70">
          {formatDateTime(topic.updatedAt, lang)}
        </span>
      </div>
    </button>
  )
}
