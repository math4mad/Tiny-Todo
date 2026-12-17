import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectKanbanColumns, selectProjectKanbanColumns, selectProjectMap } from '@/store/selectors'
import type { KanbanStage, Task } from '@/shared/types'
import { splitDoing } from '@/shared/review'
import type { KanbanColumn } from '@/store/selectors'
import { useT } from '@/i18n'
import { useCreateTask } from '@/hooks/useCreateTask'
import { maybeStartAutopilot } from '@/lib/autopilot'
import { FilterBar } from './FilterBar'
import { TaskRow } from './TaskRow'
import { STAGE_DOT, STAGE_LABEL } from '@/lib/stages'

/** Stable identity for the project-scoped selector while no project is passed. */
const EMPTY_COLUMNS: KanbanColumn[] = []

/**
 * The Done column is an archive: it can hold hundreds of rows, and mounting all
 * of them made dragging any card janky. The first paint shows the latest
 * completions only; the footer button reveals the rest on demand.
 */
const DONE_PREVIEW = 20

/**
 * The board. Without a `projectId` it is the cross-project page (filter bar on
 * top); with one it is a project's own board (Stage 12), scoped by the project
 * and offering no project filter — the page is already the scope.
 */
export function KanbanBoard({ projectId }: { projectId?: string }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const projectColumns = useAppSelector((state) =>
    projectId ? selectProjectKanbanColumns(state, projectId) : EMPTY_COLUMNS,
  )
  const allColumns = useAppSelector(selectKanbanColumns)
  const columns = projectId ? projectColumns : allColumns
  const projectMap = useAppSelector(selectProjectMap)
  const createTask = useCreateTask()
  // Stage 46 — the dragged card lives in the store so the dock can react to it.
  const dragging = useAppSelector((state) => state.ui.draggingTaskId)
  const setDragging = (id: string | null) => dispatch(uiActions.setDraggingTaskId(id))
  const [over, setOver] = useState<KanbanStage | null>(null)
  const [doneExpanded, setDoneExpanded] = useState(false)

  const drop = (stage: KanbanStage, event: React.DragEvent) => {
    event.preventDefault()
    const id = event.dataTransfer.getData('text/task-id') || dragging
    setOver(null)
    setDragging(null)
    if (!id) return
    dispatch(entitiesActions.taskStageChanged({ id, stage }))
    // Stage 39 — dropping into Doing is the "start working" gesture
    if (stage === 'doing') void maybeStartAutopilot(id)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* The cross-project board is the only one that needs the project filter. */}
      {projectId ? null : (
        <div className="flex shrink-0 items-center gap-2 px-5 pt-3">
          <FilterBar className="mb-0" />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden" data-route-scroll="main">
        <div className="flex h-full min-w-max gap-4 px-5 pb-28 pt-3">
        {columns.map((column) => {
          const active = over === column.stage
          const capped = column.stage === 'done' && !doneExpanded && column.tasks.length > DONE_PREVIEW
          const cards = capped ? column.tasks.slice(0, DONE_PREVIEW) : column.tasks
          return (
            <section
              key={column.stage}
              onDragOver={(event) => {
                event.preventDefault()
                setOver(column.stage)
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(null)
              }}
              onDrop={(event) => drop(column.stage, event)}
              className={cn(
                'group flex h-full w-[296px] shrink-0 flex-col rounded-2xl border border-line/80 bg-sidebar/65 transition-colors duration-150',
                active && 'border-accent/50 bg-accent-soft/60',
              )}
            >
              <header className="flex h-12 shrink-0 items-center gap-2 px-4">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: STAGE_DOT[column.stage] }}
                />
                <h3 className="text-label font-semibold uppercase tracking-[0.07em] text-muted">
                  {t(STAGE_LABEL[column.stage])}
                </h3>
                <span className="text-caption tabular-nums text-muted">{column.tasks.length}</span>
                <button
                  type="button"
                  className="ml-auto rounded-lg p-1.5 text-muted opacity-0 transition-all hover:bg-hover hover:text-fg group-hover:opacity-100"
                  aria-label={t('kanban.add', { stage: t(STAGE_LABEL[column.stage]) })}
                  onClick={() => createTask('', { stage: column.stage })}
                >
                  <Plus className="size-4" />
                </button>
              </header>

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-4">
                <AnimatePresence initial={false}>
                  {(column.stage === 'doing'
                    ? splitDoing(column.tasks).active
                    : cards
                  ).map((task, index) => (
                    <KanbanCard
                      key={task.id}
                      task={task}
                      index={index}
                      dragging={dragging === task.id}
                      projectTitle={task.projectId ? projectMap.get(task.projectId)?.title : undefined}
                      projectColor={task.projectId ? projectMap.get(task.projectId)?.color : undefined}
                      onDragStart={(event) => {
                        event.dataTransfer.setData('text/task-id', task.id)
                        event.dataTransfer.effectAllowed = 'copyMove'
                        setDragging(task.id)
                      }}
                      onDragEnd={() => {
                        setDragging(null)
                        setOver(null)
                      }}
                    />
                  ))}
                </AnimatePresence>

                {column.stage === 'doing' ? (
                  (() => {
                    const split = splitDoing(column.tasks)
                    return (
                      <div className="mt-3 space-y-2 border-t border-line/80 pt-3">
                        <div className="flex items-center gap-1.5 px-1.5 text-label font-semibold uppercase tracking-[0.07em] text-muted">
                          {t('kanban.review')}
                          <span className="tabular-nums">{split.review.length}</span>
                        </div>
                        {split.review.map((task) => (
                          <KanbanCard
                            key={task.id}
                            task={task}
                            index={0}
                            dragging={dragging === task.id}
                            projectTitle={task.projectId ? projectMap.get(task.projectId)?.title : undefined}
                            projectColor={task.projectId ? projectMap.get(task.projectId)?.color : undefined}
                            onDragStart={(event) => {
                              event.dataTransfer.setData('text/task-id', task.id)
                              event.dataTransfer.effectAllowed = 'copyMove'
                              setDragging(task.id)
                            }}
                            onDragEnd={() => {
                              setDragging(null)
                              setOver(null)
                            }}
                          />
                        ))}
                        {split.review.length === 0 ? (
                          <div className="px-1 py-2 text-caption leading-relaxed text-muted">
                            {t('kanban.reviewEmpty')}
                          </div>
                        ) : null}
                      </div>
                    )
                  })()
                ) : null}

                {capped ? (
                  <button
                    type="button"
                    onClick={() => setDoneExpanded(true)}
                    className="mt-1 w-full rounded-lg px-3 py-2.5 text-ui font-medium text-muted transition-colors hover:bg-hover hover:text-fg"
                  >
                    {t('group.showAllCompleted', { n: column.tasks.length })}
                  </button>
                ) : null}

                {column.tasks.length === 0 ? (
                  <div className="px-3 py-8 text-center text-meta leading-relaxed text-muted">
                    {t('kanban.empty')}
                  </div>
                ) : null}
              </div>
            </section>
          )
        })}
        </div>
      </div>
    </div>
  )
}

function KanbanCard({
  task,
  index,
  dragging,
  projectTitle,
  projectColor,
  onDragStart,
  onDragEnd,
}: {
  task: Task
  index: number
  dragging: boolean
  projectTitle?: string
  projectColor?: string
  onDragStart: (event: React.DragEvent) => void
  onDragEnd: () => void
}) {
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className="cursor-grab active:cursor-grabbing"
    >
      <motion.div
        layout="position"
        initial={{ opacity: 0, y: 5 }}
        animate={{ opacity: dragging ? 0.45 : 1, y: 0 }}
        exit={{ opacity: 0, x: -6, transition: { duration: 0.12 } }}
        transition={{
          duration: 0.18,
          delay: Math.min(index * 0.012, 0.12),
          layout: { type: 'spring', stiffness: 500, damping: 40 },
        }}
        className="rounded-xl border border-line bg-panel elev-card transition-[border-color,box-shadow] duration-150 hover:border-line-strong"
      >
        <TaskRow
          task={task}
          showProject
          projectTitle={projectTitle}
          projectColor={projectColor}
          compact
        />
      </motion.div>
    </div>
  )
}