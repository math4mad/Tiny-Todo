import { useMemo, useState } from 'react'
import { Check, Pin, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { POPOVER_ITEM } from '@/lib/styles'
import { searchTags } from '@/shared/tags'
import type { Tag } from '@/shared/types'
import { useT } from '@/i18n'

/**
 * Shared tag picker list: a search field + pinned-first tag rows.
 * Used by the task detail picker and the compact card tag menu.
 */
export function TagMenuList({
  tags,
  selectedIds,
  onToggle,
}: {
  tags: Tag[]
  selectedIds: readonly string[]
  onToggle: (tagId: string) => void
}) {
  const { t } = useT()
  const [query, setQuery] = useState('')
  const visible = useMemo(() => searchTags(tags, query), [tags, query])

  return (
    <>
      <div className="relative px-0.5 pb-1">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              if (query) {
                event.preventDefault()
                setQuery('')
              }
            }
          }}
          placeholder={t('tag.search')}
          aria-label={t('tag.search')}
          className="h-7.5 w-full rounded-md border border-line/60 bg-hover/40 pl-7 pr-7 text-meta outline-none placeholder:text-muted focus:border-accent/40"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label={t('common.clear')}
            className="absolute right-1.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted transition-colors hover:bg-hover hover:text-fg"
          >
            <X className="size-3" />
          </button>
        ) : null}
      </div>
      <div className="max-h-52 overflow-y-auto">
        {visible.map((tag) => {
          const selected = selectedIds.includes(tag.id)
          return (
            <button
              key={tag.id}
              type="button"
              onClick={() => onToggle(tag.id)}
              className={cn(POPOVER_ITEM, 'w-full')}
            >
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
              <span className="min-w-0 flex-1 truncate">{tag.title}</span>
              {tag.pinned ? <Pin className="size-3 shrink-0 text-muted" aria-hidden /> : null}
              {selected ? <Check className="size-3.5 shrink-0 text-accent" /> : null}
            </button>
          )
        })}
        {visible.length === 0 ? (
          <div className="px-2 py-2 text-meta text-muted">
            {tags.length === 0 ? t('detail.noTags') : t('tag.noMatch')}
          </div>
        ) : null}
      </div>
    </>
  )
}
