import { AnimatePresence, motion } from 'motion/react'
import { BookOpen, CalendarDays, Columns3, Inbox, Layers, Link2, MessagesSquare, Plus, Search, Star, Archive, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectFocus, selectProjects, selectSearchQuery, selectView, selectViewGroups } from '@/store/selectors'
import { useT, type MessageKey } from '@/i18n'
import { uiActions, viewIsFilterable } from '@/store/uiSlice'
import type { View, ViewKind } from '@/store/uiSlice'
import { focusQuickAdd } from '@/lib/quickAdd'
import { FilterBar } from './FilterBar'
import { ProjectSkills } from './ProjectSkills'
import { QuickAdd } from './QuickAdd'
import { TaskRow } from './TaskRow'
import { KanbanBoard } from './KanbanBoard'
import { ProjectView } from './ProjectView'
import { EmptyState, type EmptyStateAction } from './ui/EmptyState'

const EMPTY_KEYS: Record<ViewKind, { icon: typeof Inbox; title: MessageKey; body: MessageKey }> = {
  inbox: { icon: Inbox, title: 'empty.inbox.title', body: 'empty.inbox.body' },
  today: { icon: Star, title: 'empty.today.title', body: 'empty.today.body' },
  upcoming: { icon: CalendarDays, title: 'empty.upcoming.title', body: 'empty.upcoming.body' },
  anytime: { icon: Layers, title: 'empty.anytime.title', body: 'empty.anytime.body' },
  someday: { icon: Archive, title: 'empty.someday.title', body: 'empty.someday.body' },
  logbook: { icon: BookOpen, title: 'empty.logbook.title', body: 'empty.logbook.body' },
  kanban: { icon: Columns3, title: 'empty.kanban.title', body: 'empty.kanban.body' },
  blackboard: { icon: Layers, title: 'view.blackboard', body: 'empty.search.body' },
  rooms: { icon: MessagesSquare, title: 'rooms.empty', body: 'rooms.emptyHint' },
  project: { icon: Layers, title: 'empty.project.title', body: 'empty.project.body' },
  area: { icon: Layers, title: 'empty.area.title', body: 'empty.area.body' },
  tag: { icon: Layers, title: 'empty.tag.title', body: 'empty.tag.body' },
  skills: { icon: Layers, title: 'empty.search.title', body: 'empty.search.body' },
  links: { icon: Link2, title: 'links.empty.title', body: 'links.empty.body' },
  agents: { icon: Layers, title: 'agents.agents.empty', body: 'agents.agents.empty' },
}

/**
 * The middle column. Three page shapes live behind it: the cross-project lists
 * (this file), the cross-project board, and a project's own tabbed page
 * (`ProjectView`, Stage 12) — a project is a workspace, not a list.
 */
export function TaskList() {
  const view = useAppSelector(selectView)
  const focus = useAppSelector(selectFocus)

  if (view.kind === 'kanban') return <KanbanBoard />
  if (view.kind === 'project' && focus.projectId) return <ProjectView projectId={focus.projectId} />
  return <TaskListBody view={view} />
}

/** The list itself, reused by the project page's “List” tab. */
export function TaskListBody({ view }: { view: View }) {
  const groups = useAppSelector(selectViewGroups)
  const projects = useAppSelector(selectProjects)
  const query = useAppSelector(selectSearchQuery)
  const dispatch = useAppDispatch()
  const { t } = useT()

  const currentProject = view.kind === 'project' ? projects.find((item) => item.id === view.id) : undefined
  const total = groups.reduce((sum, group) => sum + group.tasks.length, 0)
  const empty = EMPTY_KEYS[view.kind]
  const hideWhen = view.kind === 'today' || view.kind === 'upcoming'

  // Every empty list offers a way out: clear the filter that hid everything,
  // go somewhere there is work, or start a to-do.
  const emptyAction: EmptyStateAction = query
    ? {
        label: t('empty.action.clearSearch'),
        icon: X,
        onClick: () => dispatch(uiActions.setSearch('')),
      }
    : view.kind === 'logbook'
      ? {
          label: t('empty.action.openToday'),
          icon: Star,
          onClick: () => dispatch(uiActions.setView({ kind: 'today' })),
        }
      : { label: t('empty.action.add'), icon: Plus, onClick: focusQuickAdd }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[760px] px-7 pb-24 pt-2">
        {view.kind === 'logbook' ? null : <QuickAdd />}

        {/* Cross-project pages narrow by project; scoped pages already are one. */}
        {viewIsFilterable(view.kind) ? <FilterBar /> : null}

        {view.kind === 'project' && view.id ? (
          <ProjectSkills projectId={view.id} projectTitle={currentProject?.title ?? ''} />
        ) : null}

        {total === 0 ? (
          <EmptyState
            icon={query ? Search : empty.icon}
            title={query ? t('empty.search.title', { q: query }) : t(empty.title)}
            body={query ? t('empty.search.body') : t(empty.body)}
            action={emptyAction}
          />
        ) : null}

        <AnimatePresence initial={false}>
          {groups.map((group) => (
            <motion.section
              key={group.key}
              layout="position"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className={cn(group.label && 'mt-6')}
            >
              {group.label ? (
                <div className="mb-1.5 flex items-baseline gap-2 px-3">
                  <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted/85">
                    {group.label}
                  </h3>
                  <span className="text-[10.5px] tabular-nums text-muted/55">{group.tasks.length}</span>
                </div>
              ) : null}

              <div className="space-y-0.5">
                <AnimatePresence initial={false}>
                  {group.tasks.map((task, index) => {
                    const project = task.projectId ? projects.find((item) => item.id === task.projectId) : undefined
                    return (
                      <motion.div
                        key={task.id}
                        layout="position"
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, x: -6, transition: { duration: 0.12 } }}
                        transition={{
                          duration: 0.18,
                          delay: Math.min(index * 0.012, 0.12),
                          layout: { type: 'spring', stiffness: 500, damping: 40 },
                        }}
                      >
                        <TaskRow
                          task={task}
                          showProject={view.kind !== 'project' && view.kind !== 'area' && view.kind !== 'tag'}
                          projectTitle={project?.title}
                          projectColor={project?.color}
                          hideWhen={hideWhen}
                        />
                      </motion.div>
                    )
                  })}
                </AnimatePresence>
              </div>
            </motion.section>
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}
