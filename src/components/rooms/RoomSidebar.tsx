import { MessagesSquare } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Lang, TranslateFn } from '@/i18n'
import type { RoomBoard, RoomTopic } from '@/shared/types'
import { TopicRow } from './TopicRow'

export function RoomSidebar({
  rooms,
  topics,
  activeRoomId,
  activeTopicId,
  lang,
  t,
  onSelectRoom,
  onSelectTopic,
}: {
  rooms: RoomBoard[]
  topics: RoomTopic[]
  activeRoomId: string | null
  activeTopicId: string | null
  lang: Lang
  t: TranslateFn
  onSelectRoom: (roomId: string) => void
  onSelectTopic: (topicId: string) => void
}) {
  return (
    <aside className="flex w-[280px] shrink-0 flex-col border-r border-line">
      <div className="shrink-0 border-b border-line px-3 py-2.5">
        <div className="flex items-center justify-between px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
          <span>{t('rooms.rooms')}</span>
          <span className="tabular-nums text-muted/70">{rooms.length}</span>
        </div>
        <div className="max-h-44 space-y-0.5 overflow-y-auto">
          {rooms.map((room) => {
            const active = room.id === activeRoomId
            return (
              <button
                key={room.id}
                type="button"
                onClick={() => onSelectRoom(room.id)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] transition-colors',
                  active
                    ? 'bg-accent-soft font-medium text-accent'
                    : 'text-soft hover:bg-hover hover:text-fg',
                )}
                title={room.source || undefined}
              >
                <MessagesSquare className="size-3.5 shrink-0 opacity-80" />
                <span className="min-w-0 flex-1 truncate">{room.title || t('rooms.untitled')}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center justify-between px-4 pb-1.5 pt-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
          <span>{t('rooms.topics')}</span>
          <span className="tabular-nums text-muted/70">{topics.length}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {topics.length === 0 ? (
            <p className="px-2 py-6 text-center text-[11px] leading-relaxed text-muted">
              {t('rooms.noTopics')}
            </p>
          ) : (
            <div className="space-y-0.5">
              {topics.map((item) => (
                <TopicRow
                  key={item.id}
                  topic={item}
                  active={item.id === activeTopicId}
                  lang={lang}
                  t={t}
                  onSelect={() => onSelectTopic(item.id)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  )
}
