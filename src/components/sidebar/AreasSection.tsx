import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MENU_ITEM, MENU_ITEM_DANGER, MENU_SURFACE } from '@/lib/styles'
import { useAppDispatch } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions, type ViewKind } from '@/store/uiSlice'
import { useAppSelector } from '@/store/hooks'
import { selectAreas, selectCounts, selectProjects, selectView } from '@/store/selectors'
import { useT } from '@/i18n'
import { NavButton, ProjectNavRow, SectionHeader } from './parts'

/**
 * The Areas list: each area row, its (non-suspended) projects and the inline
 * "new project" row when it is empty.
 */
export function AreasSection({
  onDialog,
}: {
  onDialog: (kind: 'project' | 'area' | 'tag', id: string | null) => void
}) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const view = useAppSelector(selectView)
  const counts = useAppSelector(selectCounts)
  const areas = useAppSelector(selectAreas)
  const projects = useAppSelector(selectProjects)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const active = (kind: ViewKind, id?: string) => view.kind === kind && view.id === id

  return (
    <div className="group/section">
      <SectionHeader title={t('sidebar.areas')} addLabel={t('sidebar.add', { name: t('sidebar.areas') })} onAdd={() => onDialog('area', null)} />
      <div className="space-y-px">
        {areas.map((area) => {
          const areaProjects = projects.filter((project) => project.areaId === area.id)
          const isCollapsed = collapsed[area.id] ?? false
          return (
            <div key={area.id}>
              <ContextMenu.Root>
                <ContextMenu.Trigger asChild>
                  <div className="group/area relative">
                    <NavButton
                      active={active('area', area.id)}
                      label={area.title}
                      count={counts.areas[area.id]}
                      onClick={() => dispatch(uiActions.setView({ kind: 'area', id: area.id }))}
                      trailing={
                        <span
                          role="button"
                          tabIndex={-1}
                          onClick={(event) => {
                            event.stopPropagation()
                            setCollapsed((state) => ({ ...state, [area.id]: !isCollapsed }))
                          }}
                          className="rounded p-0.5 text-muted opacity-0 transition-opacity hover:text-fg group-hover/area:opacity-100"
                          aria-label={isCollapsed ? t('sidebar.expandArea') : t('sidebar.collapseArea')}
                        >
                          <ChevronRight className={cn('size-3 transition-transform duration-200', !isCollapsed && 'rotate-90')} />
                        </span>
                      }
                    />
                  </div>
                </ContextMenu.Trigger>
                <ContextMenu.Portal>
                  <ContextMenu.Content className={cn(MENU_SURFACE, 'min-w-[180px]')}>
                    <ContextMenu.Item
                      className={MENU_ITEM}
                      onSelect={() => onDialog('area', area.id)}
                    >
                      <Pencil className="size-3.5 text-muted" /> {t('sidebar.editArea')}
                    </ContextMenu.Item>
                    <ContextMenu.Item
                      className={MENU_ITEM_DANGER}
                      onSelect={() => dispatch(entitiesActions.areaDeleted(area.id))}
                    >
                      <Trash2 className="size-3.5" /> {t('sidebar.deleteArea')}
                    </ContextMenu.Item>
                  </ContextMenu.Content>
                </ContextMenu.Portal>
              </ContextMenu.Root>
              <AnimatePresence initial={false}>
                {!isCollapsed ? (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2, ease: [0.25, 0.1, 0.25, 1] }}
                    className="overflow-hidden"
                  >
                    {areaProjects
                      .filter((project) => !project.suspendedAt)
                      .map((project) => (
                        <ProjectNavRow
                          key={project.id}
                          project={project}
                          count={counts.projects[project.id]}
                          active={active('project', project.id)}
                          indent
                          onEdit={() => onDialog('project', project.id)}
                        />
                      ))}
                    {areaProjects.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => onDialog('project', null)}
                        className="ml-7 flex h-[26px] items-center gap-1 rounded-md px-2 text-[12px] text-muted/70 transition-colors hover:text-fg"
                      >
                        <Plus className="size-3" /> {t('sidebar.project')}
                      </button>
                    ) : null}
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </div>
          )
        })}
      </div>
    </div>

  )
}
