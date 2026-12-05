import { memo } from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { AlignLeft, CalendarDays, Link2, MoreHorizontal, Repeat2, Trash2, CheckCircle2, Circle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectTagMap } from '@/store/selectors'
import type { Task } from '@/shared/types'
import { taskUri } from '@/shared/uri'
import { useT } from '@/i18n'
import { dayKey, daysFromToday, formatDay } from '@/shared/dates'
import { TodoCheckbox, PriorityFlag, TagChip, ProgressRing } from './bits'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

function DeadlineChip({ date, lang }: { date: string; lang: 'en' | 'zh' }) {
  const delta = daysFromToday(date)
  const tone = delta < 0 ? 'text-danger bg-danger/[0.09]' : delta === 0 ? 'text-[#c77700] dark:text-[#ffb340] bg-[#ff9f0a]/10' : 'text-muted'
  return (
    <span className={cn('inline-flex h-[20px] items-center gap-1 rounded-md px-1.5 text-[11px] font-medium', tone)}>
      <CalendarDays className="size-3" />
      {formatDay(date, lang)}
    </span>
  )
}

function WhenChip({ when, lang }: { when: string; lang: 'en' | 'zh' }) {
  return (
    <span className="inline-flex h-[20px] items-center gap-1 rounded-md bg-hover px-1.5 text-[11px] font-medium text-muted">
      <CalendarDays className="size-3" />
      {formatDay(when, lang)}
    </span>
  )
}

export const TaskRow = memo(function TaskRow({
  task,
  showProject,
  projectTitle,
  projectColor,
  hideWhen,
  compact,
}: {
  task: Task
  showProject?: boolean
  projectTitle?: string
  projectColor?: string
  hideWhen?: boolean
  /** Kanban card: wraps the title and drops the hover action button. */
  compact?: boolean
}) {
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const selectedId = useAppSelector((state) => state.ui.selectedTaskId)
  const tagMap = useAppSelector(selectTagMap)
  const project = useAppSelector((state) =>
    task.projectId ? (state.entities.projects.entities[task.projectId] ?? null) : null,
  )
  const selected = selectedId === task.id
  const done = task.status !== 'open'
  const checklistDone = task.checklist.filter((item) => item.done).length
  const tags = task.tagIds.map((id) => tagMap.get(id)).filter(Boolean)

  const select = () => {
    dispatch(uiActions.selectTask(task.id))
    dispatch(uiActions.setDetailOpen(true))
  }

  const remove = () => {
    dispatch(entitiesActions.taskDeleted(task.id))
    dispatch(uiActions.showToast({ message: t('task.deleted', { title: task.title }), taskId: task.id }))
    if (selected) dispatch(uiActions.selectTask(null))
  }

  const schedule = (when: string | null) => {
    dispatch(entitiesActions.taskUpdated({ id: task.id, patch: { when } }))
  }

  const menuItems = (
    <>
      <ContextMenu.Item
        className="flex cursor-default items-center gap-2 rounded-md px-2 py-[6px] text-[13px] outline-none data-[highlighted]:bg-hover"
        onSelect={() => dispatch(entitiesActions.taskCompletionToggled(task.id))}
      >
        {done ? <Circle className="size-3.5 text-muted" /> : <CheckCircle2 className="size-3.5 text-muted" />}
        {done ? t('task.incomplete') : t('task.complete')}
      </ContextMenu.Item>
      <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
      <ContextMenu.Item
        className="flex cursor-default items-center rounded-md px-2 py-[6px] text-[13px] outline-none data-[highlighted]:bg-hover"
        onSelect={() => schedule(dayKey())}
      >
        {t('task.scheduleToday')}
      </ContextMenu.Item>
      <ContextMenu.Item
        className="flex cursor-default items-center rounded-md px-2 py-[6px] text-[13px] outline-none data-[highlighted]:bg-hover"
        onSelect={() => schedule(dayKey(new Date(Date.now() + 86_400_000)))}
      >
        {t('task.scheduleTomorrow')}
      </ContextMenu.Item>
      <ContextMenu.Item
        className="flex cursor-default items-center rounded-md px-2 py-[6px] text-[13px] outline-none data-[highlighted]:bg-hover"
        onSelect={() => schedule('someday')}
      >
        {t('task.moveSomeday')}
      </ContextMenu.Item>
      <ContextMenu.Item
        className="flex cursor-default items-center rounded-md px-2 py-[6px] text-[13px] outline-none data-[highlighted]:bg-hover"
        onSelect={() => schedule(null)}
      >
        {t('task.clearSchedule')}
      </ContextMenu.Item>
      <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
      <ContextMenu.Item
        className="flex cursor-default items-center gap-2 rounded-md px-2 py-[6px] text-[13px] outline-none data-[highlighted]:bg-hover"
        onSelect={() => {
          void navigator.clipboard.writeText(taskUri(project, task.id))
          dispatch(uiActions.showToast({ message: t('task.linkCopied') }))
        }}
      >
        <Link2 className="size-3.5" /> {t('task.copyLink')}
      </ContextMenu.Item>
      <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
      <ContextMenu.Item
        className="flex cursor-default items-center gap-2 rounded-md px-2 py-[6px] text-[13px] text-danger outline-none data-[highlighted]:bg-danger/10"
        onSelect={remove}
      >
        <Trash2 className="size-3.5" /> {t('task.delete')}
      </ContextMenu.Item>
    </>
  )

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <div
          onClick={select}
          className={cn(
            'group relative flex cursor-default items-start gap-3 rounded-[10px] px-3 py-[8px] text-left outline-none transition-[background-color,box-shadow,opacity] duration-150',
            selected
              ? 'bg-accent-soft/80 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_12%,transparent)]'
              : 'hover:bg-hover/65',
            done && 'opacity-55',
          )}
        >
          <TodoCheckbox
            checked={done}
            priority={task.priority}
            onToggle={() => dispatch(entitiesActions.taskCompletionToggled(task.id))}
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
                  'min-w-0 text-left text-[14px] leading-[22px] tracking-[-0.012em]',
                  compact ? 'line-clamp-2' : 'truncate',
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
              <div className="mt-[2px] flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted/90">
                {showProject && projectTitle ? (
                  <span className="inline-flex items-center gap-1">
                    <span className="size-[6px] rounded-full" style={{ backgroundColor: projectColor ?? '#8e8e93' }} />
                    {projectTitle}
                  </span>
                ) : null}
                {task.when && task.when !== 'someday' && !hideWhen ? <WhenChip when={task.when} lang={lang} /> : null}
                {task.when === 'someday' ? <span className="text-[11px] text-muted">{t('task.someday')}</span> : null}
                {task.deadline ? <DeadlineChip date={task.deadline} lang={lang} /> : null}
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

          {compact ? null : (
            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="rounded-md p-1 text-muted transition-colors hover:bg-active hover:text-fg"
                    aria-label={t('task.actions')}
                    onClick={(event) => event.stopPropagation()}
                  >
                    <MoreHorizontal className="size-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => dispatch(entitiesActions.taskCompletionToggled(task.id))}>
                    {done ? t('task.incomplete') : t('task.complete')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => schedule(dayKey())}>{t('task.scheduleToday')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => schedule(dayKey(new Date(Date.now() + 86_400_000)))}>
                    {t('task.scheduleTomorrow')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => schedule('someday')}>{t('task.moveSomeday')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => schedule(null)}>{t('task.clearSchedule')}</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-danger" onSelect={remove}>
                    {t('task.delete')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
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
