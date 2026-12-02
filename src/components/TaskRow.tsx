import { memo } from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { AlignLeft, CalendarDays, MoreHorizontal, Repeat2, Trash2, CheckCircle2, Circle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { libraryActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectTagMap } from '@/store/selectors'
import type { Task } from '@/shared/types'
import { dayKey, daysFromToday, formatDay } from '@/shared/dates'
import { TodoCheckbox, PriorityFlag, TagChip, ProgressRing } from './bits'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

function DeadlineChip({ date }: { date: string }) {
  const delta = daysFromToday(date)
  const tone = delta < 0 ? 'text-danger bg-danger/10' : delta === 0 ? 'text-[#ff9f0a] bg-[#ff9f0a]/12' : 'text-muted'
  return (
    <span className={cn('inline-flex h-[19px] items-center gap-1 rounded-full px-1.5 text-[11px] font-medium', tone)}>
      <CalendarDays className="size-3" />
      {formatDay(date)}
    </span>
  )
}

function WhenChip({ when }: { when: string }) {
  return (
    <span className="inline-flex h-[19px] items-center gap-1 rounded-full bg-hover px-1.5 text-[11px] font-medium text-muted">
      <CalendarDays className="size-3" />
      {formatDay(when)}
    </span>
  )
}

export const TaskRow = memo(function TaskRow({
  task,
  showProject,
  projectTitle,
  projectColor,
  hideWhen,
}: {
  task: Task
  showProject?: boolean
  projectTitle?: string
  projectColor?: string
  hideWhen?: boolean
}) {
  const dispatch = useAppDispatch()
  const selectedId = useAppSelector((state) => state.ui.selectedTaskId)
  const tagMap = useAppSelector(selectTagMap)
  const selected = selectedId === task.id
  const done = task.status !== 'open'
  const checklistDone = task.checklist.filter((item) => item.done).length
  const tags = task.tagIds.map((id) => tagMap.get(id)).filter(Boolean)

  const select = () => {
    dispatch(uiActions.selectTask(task.id))
    dispatch(uiActions.setDetailOpen(true))
  }

  const remove = () => {
    dispatch(libraryActions.taskDeleted(task.id))
    dispatch(uiActions.showToast({ message: `Deleted “${task.title}”`, taskId: task.id }))
    if (selected) dispatch(uiActions.selectTask(null))
  }

  const schedule = (when: string | null) => {
    dispatch(libraryActions.taskUpdated({ id: task.id, patch: { when } }))
  }

  const menuItems = (
    <>
      <ContextMenu.Item
        className="flex cursor-default items-center gap-2 rounded-md px-2 py-[6px] text-[13px] outline-none data-[highlighted]:bg-hover"
        onSelect={() => dispatch(libraryActions.taskCompletionToggled(task.id))}
      >
        {done ? <Circle className="size-3.5 text-muted" /> : <CheckCircle2 className="size-3.5 text-muted" />}
        {done ? 'Mark incomplete' : 'Complete'}
      </ContextMenu.Item>
      <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
      <ContextMenu.Item
        className="flex cursor-default items-center rounded-md px-2 py-[6px] text-[13px] outline-none data-[highlighted]:bg-hover"
        onSelect={() => schedule(dayKey())}
      >
        Schedule for Today
      </ContextMenu.Item>
      <ContextMenu.Item
        className="flex cursor-default items-center rounded-md px-2 py-[6px] text-[13px] outline-none data-[highlighted]:bg-hover"
        onSelect={() => schedule(dayKey(new Date(Date.now() + 86_400_000)))}
      >
        Schedule for Tomorrow
      </ContextMenu.Item>
      <ContextMenu.Item
        className="flex cursor-default items-center rounded-md px-2 py-[6px] text-[13px] outline-none data-[highlighted]:bg-hover"
        onSelect={() => schedule('someday')}
      >
        Move to Someday
      </ContextMenu.Item>
      <ContextMenu.Item
        className="flex cursor-default items-center rounded-md px-2 py-[6px] text-[13px] outline-none data-[highlighted]:bg-hover"
        onSelect={() => schedule(null)}
      >
        Clear schedule
      </ContextMenu.Item>
      <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
      <ContextMenu.Item
        className="flex cursor-default items-center gap-2 rounded-md px-2 py-[6px] text-[13px] text-danger outline-none data-[highlighted]:bg-danger/10"
        onSelect={remove}
      >
        <Trash2 className="size-3.5" /> Delete
      </ContextMenu.Item>
    </>
  )

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <div
          onClick={select}
          className={cn(
            'group relative flex cursor-default items-start gap-2.5 rounded-xl px-2.5 py-[9px] text-left outline-none transition-colors duration-150',
            selected ? 'bg-accent-soft' : 'hover:bg-hover/80',
            done && 'opacity-60',
          )}
        >
          <TodoCheckbox
            checked={done}
            priority={task.priority}
            onToggle={() => dispatch(libraryActions.taskCompletionToggled(task.id))}
          />

          <div className="min-w-0 flex-1 pt-px">
            <div className="flex items-center gap-1.5">
              <PriorityFlag value={task.priority} />
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  select()
                }}
                className={cn(
                  'min-w-0 truncate text-left text-[13.5px] leading-[19px] tracking-[-0.01em]',
                  done && 'line-through decoration-1',
                )}
              >
                {task.title}
              </button>
              {task.repeat ? <Repeat2 className="size-3 shrink-0 text-muted" /> : null}
            </div>

            {(showProject && projectTitle) ||
            (task.when && task.when !== 'someday' && !hideWhen) ||
            task.deadline ||
            tags.length > 0 ||
            task.notes ||
            task.checklist.length > 0 ? (
              <div className="mt-[3px] flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
                {showProject && projectTitle ? (
                  <span className="inline-flex items-center gap-1">
                    <span className="size-[6px] rounded-full" style={{ backgroundColor: projectColor ?? '#8e8e93' }} />
                    {projectTitle}
                  </span>
                ) : null}
                {task.when && task.when !== 'someday' && !hideWhen ? <WhenChip when={task.when} /> : null}
                {task.when === 'someday' ? <span className="text-[11px] text-muted">Someday</span> : null}
                {task.deadline ? <DeadlineChip date={task.deadline} /> : null}
                {task.notes ? <AlignLeft className="size-3" /> : null}
                {task.checklist.length > 0 ? (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <ProgressRing done={checklistDone} total={task.checklist.length} />
                    {checklistDone}/{task.checklist.length}
                  </span>
                ) : null}
                {tags.map((tag) => (tag ? <TagChip key={tag.id} tag={tag} /> : null))}
              </div>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="rounded-md p-1 text-muted transition-colors hover:bg-active hover:text-fg"
                  aria-label="To-do actions"
                  onClick={(event) => event.stopPropagation()}
                >
                  <MoreHorizontal className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => dispatch(libraryActions.taskCompletionToggled(task.id))}>
                  {done ? 'Mark incomplete' : 'Complete'}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => schedule(dayKey())}>Schedule for Today</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => schedule(dayKey(new Date(Date.now() + 86_400_000)))}>
                  Schedule for Tomorrow
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => schedule('someday')}>Move to Someday</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => schedule(null)}>Clear schedule</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-danger" onSelect={remove}>
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className="z-50 min-w-[190px] rounded-xl border border-line bg-panel/95 p-1 text-fg shadow-xl backdrop-blur-xl data-[state=open]:animate-[pop-in_140ms_cubic-bezier(0.2,0.9,0.3,1.1)]">
          {menuItems}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
})
