import { useState } from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { Hash, Pencil, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MENU_ITEM, MENU_ITEM_DANGER, MENU_SURFACE } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions, type ViewKind } from '@/store/uiSlice'
import { selectCounts, selectTags, selectView } from '@/store/selectors'
import { useT } from '@/i18n'
import { NavButton, SectionHeader } from './parts'

/** The tag list, with the same rename / delete context menu as the others. */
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
        {tags.map((tag) => (
          <ContextMenu.Root key={tag.id}>
            <ContextMenu.Trigger asChild>
              <div>
                <NavButton
                  active={active('tag', tag.id)}
                  label={tag.title}
                  icon={Hash}
                  dotColor={tag.color}
                  count={counts.tags[tag.id]}
                  onClick={() => dispatch(uiActions.setView({ kind: 'tag', id: tag.id }))}
                />
              </div>
            </ContextMenu.Trigger>
            <ContextMenu.Portal>
              <ContextMenu.Content className={cn(MENU_SURFACE, 'min-w-[180px]')}>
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
        {tags.length === 0 ? (
          <button
            type="button"
            onClick={() => onDialog('tag', null)}
            className="flex h-[26px] items-center gap-1 rounded-md px-2 text-[12px] text-muted/70 transition-colors hover:text-fg"
          >
            <Plus className="size-3" /> {t('sidebar.newTag')}
          </button>
        ) : null}
      </div>
    </div>
  )
}
