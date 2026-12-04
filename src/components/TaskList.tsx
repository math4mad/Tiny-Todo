import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { BookOpen, CalendarDays, Columns3, Inbox, Layers, Link2, Search, Sun, Archive } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppSelector } from '@/store/hooks'
import { selectFocus, selectProjects, selectSearchQuery, selectView, selectViewGroups } from '@/store/selectors'
import { useT, type MessageKey } from '@/i18n'
import { viewIsFilterable } from '@/store/uiSlice'
import type { ViewKind } from '@/store/uiSlice'
import { FilterBar } from './FilterBar'
import { ProjectSkills } from './ProjectSkills'
import { GitTree } from './GitTree'
import { FileTreePanel } from './FileTreePanel'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'
import { QuickAdd } from './QuickAdd'
import { TaskRow } from './TaskRow'
import { KanbanBoard } from './KanbanBoard'

const EMPTY_KEYS: Record<ViewKind, { icon: typeof Inbox; title: MessageKey; body: MessageKey }> = {
  inbox: { icon: Inbox, title: 'empty.inbox.title', body: 'empty.inbox.body' },
  today: { icon: Sun, title: 'empty.today.title', body: 'empty.today.body' },
  upcoming: { icon: CalendarDays, title: 'empty.upcoming.title', body: 'empty.upcoming.body' },
  anytime: { icon: Layers, title: 'empty.anytime.title', body: 'empty.anytime.body' },
  someday: { icon: Archive, title: 'empty.someday.title', body: 'empty.someday.body' },
  logbook: { icon: BookOpen, title: 'empty.logbook.title', body: 'empty.logbook.body' },
  kanban: { icon: Columns3, title: 'empty.kanban.title', body: 'empty.kanban.body' },
  project: { icon: Layers, title: 'empty.project.title', body: 'empty.project.body' },
  area: { icon: Layers, title: 'empty.area.title', body: 'empty.area.body' },
  tag: { icon: Layers, title: 'empty.tag.title', body: 'empty.tag.body' },
  skills: { icon: Layers, title: 'empty.search.title', body: 'empty.search.body' },
  links: { icon: Link2, title: 'links.empty.title', body: 'links.empty.body' },
}

export function TaskList() {
  const groups = useAppSelector(selectViewGroups)
  const view = useAppSelector(selectView)
  const projects = useAppSelector(selectProjects)
  const query = useAppSelector(selectSearchQuery)
  const focus = useAppSelector(selectFocus)
  const { t } = useT()
  const [projectTab, setProjectTab] = useState<'files' | 'board'>('files')

  const currentProject = focus.projectId
    ? (projects.find((item) => item.id === focus.projectId) ?? undefined)
    : undefined
  const total = groups.reduce((sum, group) => sum + group.tasks.length, 0)
  const empty = EMPTY_KEYS[view.kind]
  const EmptyIcon = empty.icon
  const hideWhen = view.kind === 'today' || view.kind === 'upcoming'

  if (view.kind === 'kanban') return <KanbanBoard />

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[740px] px-5 pb-24 pt-1">
        {view.kind === 'logbook' ? null : <QuickAdd />}

        {/* Cross-project pages narrow by project; scoped pages already are one. */}
        {viewIsFilterable(view.kind) ? <FilterBar /> : null}

        {focus.projectId ? (
          <>
            <Tabs value={projectTab} onValueChange={(value) => setProjectTab(value as 'files' | 'board')}>
              <TabsList className="mb-3">
                <TabsTrigger value="files">
                  <Layers className="size-3.5" />
                  {t('project.tab.files')}
                </TabsTrigger>
                <TabsTrigger value="board">
                  <Columns3 className="size-3.5" />
                  {t('project.tab.board')}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="files">
                <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
                  <GitTree projectId={focus.projectId} />
                  <FileTreePanel projectId={focus.projectId} />
                </div>
              </TabsContent>

              <TabsContent value="board">
                <div className="h-[540px]">
                  <KanbanBoard projectId={focus.projectId} />
                </div>
              </TabsContent>
            </Tabs>
            <ProjectSkills projectId={focus.projectId} projectTitle={currentProject?.title ?? ''} />
          </>
        ) : null}

        {total === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 pb-10 pt-24 text-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-hover/80 text-muted">
              {query ? <Search className="size-6" /> : <EmptyIcon className="size-6" />}
            </div>
            <div className="text-[15px] font-semibold tracking-tight">
              {query ? t('empty.search.title', { q: query }) : t(empty.title)}
            </div>
            <p className="mt-1 max-w-[280px] text-[12.5px] leading-relaxed text-muted">
              {query ? t('empty.search.body') : t(empty.body)}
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
