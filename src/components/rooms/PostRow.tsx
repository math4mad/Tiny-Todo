import { cn } from '@/lib/utils'
import { formatDateTime } from '@/shared/dates'
import type { Lang, TranslateFn } from '@/i18n'
import type { RoomPost } from '@/shared/types'

export function PostRow({ post, lang, t }: { post: RoomPost; lang: Lang; t: TranslateFn }) {
  const mine = post.role === 'human'
  const failed = Boolean(post.error)
  const roleLabel =
    post.role === 'human'
      ? t('rooms.role.human')
      : post.role === 'agent'
        ? t('rooms.role.agent')
        : t('rooms.role.system')

  return (
    <div className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'min-w-0 max-w-[86%] rounded-xl border px-3 py-2',
          failed
            ? 'border-danger/30 bg-danger/5'
            : mine
              ? 'border-accent/20 bg-accent-soft'
              : 'border-line bg-panel',
        )}
      >
        <div
          className={cn(
            'flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-muted',
            mine && 'justify-end',
          )}
        >
          <span className="font-semibold text-soft">{post.authorName || roleLabel}</span>
          <span
            className={cn(
              'rounded px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide',
              failed ? 'bg-danger/10 text-danger' : mine ? 'bg-accent/15 text-accent' : 'bg-hover text-muted',
            )}
          >
            {roleLabel}
          </span>
          {post.model ? (
            <span className="max-w-[180px] truncate font-mono text-[9.5px] text-muted/80" title={post.model}>
              {post.model}
            </span>
          ) : null}
          {post.provider ? <span className="text-[9.5px] text-muted/80">{post.provider}</span> : null}
          {post.via ? (
            <span className="text-[9.5px] uppercase tracking-wide text-muted/70">
              {post.via === 'surrogate' ? t('rooms.viaSurrogate') : post.via}
            </span>
          ) : null}
          {post.billing ? <span className="text-[9.5px] text-muted/70">{post.billing}</span> : null}
          {typeof post.durationMs === 'number' ? (
            <span className="text-[9.5px] tabular-nums text-muted/70">
              {(post.durationMs / 1000).toFixed(1)}s
            </span>
          ) : null}
          <span className="text-[9.5px] text-muted/70">{formatDateTime(post.createdAt, lang)}</span>
        </div>
        <p className="mt-1 whitespace-pre-wrap break-words text-[12.5px] leading-[1.55] text-fg">
          {post.body}
        </p>
        {failed && post.error ? <p className="mt-1 text-[10.5px] text-danger">{post.error}</p> : null}
      </div>
    </div>
  )
}
