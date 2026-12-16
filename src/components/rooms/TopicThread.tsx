import { CheckCircle2, Loader2, MessageSquare, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/shared/dates'
import type { Lang, TranslateFn } from '@/i18n'
import type { RoomPost, RoomTopic } from '@/shared/types'
import { Button } from '../ui/button'
import { PostRow } from './PostRow'

export function TopicThread({
  topic,
  posts,
  lang,
  t,
  resolving,
  summoning,
  onResolve,
}: {
  topic: RoomTopic
  posts: RoomPost[]
  lang: Lang
  t: TranslateFn
  resolving: boolean
  summoning: boolean
  onResolve: () => void
}) {
  return (
    <>
      <header className="shrink-0 border-b border-line px-6 py-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              'rounded px-1.5 py-0.5 text-[10px] font-semibold',
              topic.kind === 'request'
                ? 'bg-danger/10 text-danger'
                : 'bg-accent-soft text-accent',
            )}
          >
            {topic.kind === 'request' ? t('rooms.request') : t('rooms.note')}
          </span>
          <span
            className={cn(
              'rounded px-1.5 py-0.5 text-[10px] font-semibold',
              topic.status === 'resolved'
                ? 'bg-success/10 text-success'
                : 'bg-hover text-muted',
            )}
          >
            {topic.status === 'resolved' ? t('rooms.resolved') : t('rooms.open')}
          </span>
          {topic.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full bg-hover px-1.5 py-0.5 text-[10px] text-muted"
            >
              #{tag}
            </span>
          ))}
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            disabled={resolving || summoning}
            onClick={() => void onResolve()}
          >
            {resolving ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : topic.status === 'resolved' ? (
              <RotateCcw className="size-3.5" />
            ) : (
              <CheckCircle2 className="size-3.5" />
            )}
            {topic.status === 'resolved' ? t('rooms.reopen') : t('rooms.resolve')}
          </Button>
        </div>
        <h3 className="mt-2 text-[19px] font-semibold leading-tight tracking-[-0.02em]">
          {topic.title || t('rooms.untitled')}
        </h3>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
          <span>
            {t('rooms.createdBy', {
              name: topic.createdBy || t('rooms.role.system'),
            })}
          </span>
          <span className="text-muted/40">·</span>
          <span>{t('rooms.updatedAt', { date: formatDateTime(topic.updatedAt, lang) })}</span>
          <span className="text-muted/40">·</span>
          <span>{t('rooms.posts', { n: posts.length })}</span>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4" data-route-scroll="main">
        {posts.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
            <MessageSquare className="size-5 text-muted/50" />
            <p className="text-[11px] text-muted">{t('rooms.noPosts')}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {posts.map((post) => (
              <PostRow key={post.id} post={post} lang={lang} t={t} />
            ))}
          </div>
        )}
      </div>
    </>
  )
}
