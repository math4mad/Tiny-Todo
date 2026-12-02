import { AnimatePresence, motion } from 'motion/react'
import { BookOpen, CalendarDays, Inbox, Layers, Search, Sun, Archive } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppSelector } from '@/store/hooks'
import { selectProjects, selectSearchQuery, selectView, selectViewGroups } from '@/store/selectors'
import type { ViewKind } from '@/store/uiSlice'
import { QuickAdd } from './QuickAdd'
import { TaskRow } from './TaskRow'

const EMPTY: Record<ViewKind, { icon: typeof Inbox; title: string; body: string }> = {
  inbox: { icon: Inbox, title: 'Inbox zero', body: 'New to-dos without a project land here.' },
  today: { icon: Sun, title: 'Nothing due today', body: 'Add a to-do or schedule one for today.' },
  upcoming: { icon: CalendarDays, title: 'Nothing upcoming', body: 'Scheduled to-dos will show up here by day.' },
  anytime: { icon: Layers, title: 'No open to-dos', body: 'Anything without a date lives here.' },
  someday: { icon: Archive, title: 'No someday to-dos', body: 'Park ideas here until you are ready.' },
  logbook: { icon: BookOpen, title: 'Logbook is empty', body: 'Completed to-dos are archived here.' },
  project: { icon: Layers, title: 'This project is clear', body: 'Add the first to-do above.' },
  area: { icon: Layers, title: 'Nothing in this area', body: 'Add to-dos to a project in this area.' },
  tag: { icon: Layers, title: 'Nothing tagged', body: 'Tag a to-do with @ to see it here.' },
}

export function TaskList() {
  const groups = useAppSelector(selectViewGroups)
  const view = useAppSelector(selectView)
  const projects = useAppSelector(selectProjects)
  const query = useAppSelector(selectSearchQuery)

  const total = groups.reduce((sum, group) => sum + group.tasks.length, 0)
  const empty = EMPTY[view.kind]
  const EmptyIcon = empty.icon
  const hideWhen = view.kind === 'today' || view.kind === 'upcoming'

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[740px] px-5 pb-24 pt-1">
        {view.kind === 'logbook' ? null : <QuickAdd />}

        {total === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 pb-10 pt-24 text-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-hover/80 text-muted">
              {query ? <Search className="size-6" /> : <EmptyIcon className="size-6" />}
            </div>
            <div className="text-[15px] font-semibold tracking-tight">
              {query ? `No results for “${query}”` : empty.title}
            </div>
            <p className="mt-1 max-w-[280px] text-[12.5px] leading-relaxed text-muted">
              {query ? 'Try a different word, or clear the search.' : empty.body}
            </p>
          </div>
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
              className={cn(group.label && 'mt-4')}
            >
              {group.label ? (
                <div className="mb-1 flex items-baseline gap-2 px-2.5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted">
                    {group.label}
                  </h3>
                  <span className="text-[11px] tabular-nums text-muted/60">{group.tasks.length}</span>
                </div>
              ) : null}

              <div className="space-y-px">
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
