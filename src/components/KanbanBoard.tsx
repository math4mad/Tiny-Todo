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
import { CHAT_CONTEXT_DRAG_MIME, taskChatContextRef } from '@/shared/chatContext'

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
        <div className="flex shrink-0 items-center gap-2 px-4 pt-2">
          <FilterBar className="mb-0" />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden" data-route-scroll="main">
        <div className="flex h-full min-w-max gap-3 px-4 pb-24 pt-2">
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
                'group flex h-full w-[268px] shrink-0 flex-col rounded-lg border border-line/60 bg-sidebar/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] transition-colors duration-150',
                active && 'border-accent/40 bg-accent-soft/60',
              )}
            >
              <header className="flex h-10 shrink-0 items-center gap-2 px-3">
                <span
                  className="size-[7px] rounded-full"
                  style={{ backgroundColor: STAGE_DOT[column.stage] }}
                />
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted">
                  {t(STAGE_LABEL[column.stage])}
                </h3>
                <span className="text-[11px] tabular-nums text-muted/60">{column.tasks.length}</span>
                <button
                  type="button"
                  className="ml-auto rounded p-0.5 text-muted opacity-0 transition-all hover:bg-hover hover:text-fg group-hover:opacity-100"
                  aria-label={t('kanban.add', { stage: t(STAGE_LABEL[column.stage]) })}
                  onClick={() => createTask('', { stage: column.stage })}
                >
                  <Plus className="size-3.5" />
                </button>
              </header>

              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-1.5 pb-4">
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
                        event.dataTransfer.setData(
                          CHAT_CONTEXT_DRAG_MIME,
                          JSON.stringify(taskChatContextRef(task, task.projectId ? (projectMap.get(task.projectId) ?? null) : null)),
                        )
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
                      <div className="mt-2 space-y-1 border-t border-line/70 pt-2">
                        <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-muted/70">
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
                              event.dataTransfer.setData(
                                CHAT_CONTEXT_DRAG_MIME,
                                JSON.stringify(taskChatContextRef(task, task.projectId ? (projectMap.get(task.projectId) ?? null) : null)),
                              )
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
                          <div className="px-1 py-2 text-[10.5px] leading-relaxed text-muted/60">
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
                    className="mt-1 w-full rounded-md px-3 py-2 text-[11px] font-medium text-muted transition-colors hover:bg-hover hover:text-fg"
                  >
                    {t('group.showAllCompleted', { n: column.tasks.length })}
                  </button>
                ) : null}

                {column.tasks.length === 0 ? (
                  <div className="px-3 py-8 text-center text-[11.5px] leading-relaxed text-muted/70">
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
        className="rounded-lg border border-line/70 bg-panel shadow-[0_1px_2px_hsl(var(--shadow-color)/0.05),0_3px_10px_hsl(var(--shadow-color)/0.035)] transition-shadow duration-150 hover:shadow-[0_2px_5px_hsl(var(--shadow-color)/0.07),0_6px_16px_hsl(var(--shadow-color)/0.05)]"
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