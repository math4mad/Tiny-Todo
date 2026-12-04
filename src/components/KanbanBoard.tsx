import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectKanbanColumns, selectProjectMap, selectProjectWorkspace } from '@/store/selectors'
import type { KanbanStage, Task } from '@/shared/types'
import { useT, type MessageKey } from '@/i18n'
import { useCreateTask } from '@/hooks/useCreateTask'
import { FilterBar } from './FilterBar'
import { TaskRow } from './TaskRow'

const STAGE_LABEL: Record<KanbanStage, MessageKey> = {
  inbox: 'kanban.inbox',
  todo: 'kanban.todo',
  doing: 'kanban.doing',
  done: 'kanban.done',
}

const STAGE_DOT: Record<KanbanStage, string> = {
  inbox: '#8e8e93',
  todo: '#0a84ff',
  doing: '#ff9f0a',
  done: '#30d158',
}

export function KanbanBoard({ projectId }: { projectId?: string } = {}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const filteredColumns = useAppSelector(selectKanbanColumns)
  const projectMap = useAppSelector(selectProjectMap)
  const workspace = useAppSelector((state) =>
    projectId ? selectProjectWorkspace(state, projectId) : null,
  )
  const createTask = useCreateTask()
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<KanbanStage | null>(null)

  // A project board is scoped to that project's tasks; the cross-project board
  // keeps the filtered columns it always used.
  const columns = useMemo(() => {
    if (!projectId || !workspace) return filteredColumns
    const all = [...workspace.openTasks, ...workspace.doneTasks]
    return (['inbox', 'todo', 'doing', 'done'] as KanbanStage[]).map((stage) => ({
      stage,
      tasks: all.filter((task) => task.stage === stage),
    }))
  }, [projectId, workspace, filteredColumns])

  const drop = (stage: KanbanStage, event: React.DragEvent) => {
    event.preventDefault()
    const id = event.dataTransfer.getData('text/task-id') || dragging
    setOver(null)
    setDragging(null)
    if (id) dispatch(entitiesActions.taskStageChanged({ id, stage }))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* The board is cross-project, so the project filter is the first thing it offers. */}
      {!projectId ? (
        <div className="flex shrink-0 items-center gap-2 px-4 pt-2">
          <FilterBar className="mb-0" />
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden">
        <div className="flex h-full min-w-max gap-3 px-4 pb-24 pt-2">
        {columns.map((column) => {
          const active = over === column.stage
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
                'group flex h-full w-[262px] shrink-0 flex-col rounded-2xl border border-transparent bg-sidebar/60 transition-colors duration-150',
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
                  {column.tasks.map((task, index) => (
                    <KanbanCard
                      key={task.id}
                      task={task}
                      index={index}
                      dragging={dragging === task.id}
                      projectTitle={task.projectId ? projectMap.get(task.projectId)?.title : undefined}
                      projectColor={task.projectId ? projectMap.get(task.projectId)?.color : undefined}
                      onDragStart={(event) => {
                        event.dataTransfer.setData('text/task-id', task.id)
                        event.dataTransfer.effectAllowed = 'move'
                        setDragging(task.id)
                      }}
                      onDragEnd={() => {
                        setDragging(null)
                        setOver(null)
                      }}
                    />
                  ))}
                </AnimatePresence>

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
        className="rounded-xl border border-line/70 bg-panel shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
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