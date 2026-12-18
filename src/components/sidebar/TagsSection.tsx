import { useMemo, useState } from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { Hash, Pencil, Pin, PinOff, Plus, Search, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MENU_ITEM, MENU_ITEM_DANGER, MENU_SURFACE } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions, type ViewKind } from '@/store/uiSlice'
import { selectCounts, selectTags, selectView } from '@/store/selectors'
import { searchTags } from '@/shared/tags'
import { useT } from '@/i18n'
import { NavButton, SectionHeader } from './parts'

/** The tag list, with search, pinned-first rows and the rename / delete menu. */
export function TagsSection({
  onDialog,
}: {
  onDialog: (kind: 'project' | 'area' | 'tag', id: string | null) => void
}) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const view = useAppSelector(selectView)
  const counts = useAppSelector(selectCounts)
  const tags = useAppSelector(selectTags)
  const [collapsed, setCollapsed] = useState(false)
  const [query, setQuery] = useState('')
  const visible = useMemo(() => searchTags(tags, query), [tags, query])
  const active = (kind: ViewKind, id?: string) => view.kind === kind && view.id === id

  return (
    <div className="group/section mt-5">
      <SectionHeader
        title={t('sidebar.tags')}
        addLabel={t('sidebar.add', { name: t('sidebar.tags') })}
        onAdd={() => onDialog('tag', null)}
        collapsed={collapsed}
        onToggle={() => setCollapsed((value) => !value)}
      />
      <div className={cn('space-y-px', collapsed && 'hidden')}>
        {tags.length > 0 ? (
          <div className="relative mb-1 px-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('tag.search')}
              aria-label={t('tag.search')}
              className="h-7.5 w-full rounded-md border border-line/60 bg-hover/40 pl-7 pr-7 text-meta outline-none placeholder:text-muted focus:border-accent/40"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('common.clear')}
                className="absolute right-2 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted transition-colors hover:bg-hover hover:text-fg"
              >
                <X className="size-3" />
              </button>
            ) : null}
          </div>
        ) : null}
        {visible.map((tag) => (
          <ContextMenu.Root key={tag.id}>
            <ContextMenu.Trigger asChild>
              <div>
                <NavButton
                  active={active('tag', tag.id)}
                  label={tag.title}
                  icon={Hash}
                  dotColor={tag.color}
                  count={counts.tags[tag.id]}
                  trailing={
                    tag.pinned ? (
                      <Pin className="size-3 shrink-0 text-muted" aria-label={t('sidebar.pinTag')} />
                    ) : undefined
                  }
                  onClick={() => dispatch(uiActions.setView({ kind: 'tag', id: tag.id }))}
                />
              </div>
            </ContextMenu.Trigger>
            <ContextMenu.Portal>
              <ContextMenu.Content className={cn(MENU_SURFACE, 'min-w-[180px]')}>
                <ContextMenu.Item
                  className={MENU_ITEM}
                  onSelect={() =>
                    dispatch(entitiesActions.tagUpdated({ id: tag.id, patch: { pinned: !tag.pinned } }))
                  }
                >
                  {tag.pinned ? (
                    <PinOff className="size-3.5 text-muted" />
                  ) : (
                    <Pin className="size-3.5 text-muted" />
                  )}
                  {t(tag.pinned ? 'sidebar.unpinTag' : 'sidebar.pinTag')}
                </ContextMenu.Item>
                <ContextMenu.Item
                  className={MENU_ITEM}
                  onSelect={() => onDialog('tag', tag.id)}
                >
                  <Pencil className="size-3.5 text-muted" /> {t('sidebar.editTag')}
                </ContextMenu.Item>
                <ContextMenu.Item
                  className={MENU_ITEM_DANGER}
                  onSelect={() => dispatch(entitiesActions.tagDeleted(tag.id))}
                >
                  <Trash2 className="size-3.5" /> {t('sidebar.deleteTag')}
                </ContextMenu.Item>
              </ContextMenu.Content>
            </ContextMenu.Portal>
          </ContextMenu.Root>
        ))}
        {tags.length > 0 && visible.length === 0 ? (
          <div className="px-2 py-1.5 text-meta text-muted">{t('tag.noMatch')}</div>
        ) : null}
        {tags.length === 0 ? (
          <button
            type="button"
            onClick={() => onDialog('tag', null)}
            className="flex h-[26px] items-center gap-1 rounded-md px-2 text-meta text-muted transition-colors hover:text-fg"
          >
            <Plus className="size-3" /> {t('sidebar.newTag')}
          </button>
        ) : null}
      </div>
    </div>
  )
}
