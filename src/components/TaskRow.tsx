import { memo, useEffect, useState } from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { AlertCircle, AlignLeft, CalendarDays, Copy, Loader2, Pin, Repeat2, Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ICON_BTN, MENU_SURFACE } from '@/lib/styles'
import { useAppSelector } from '@/store/hooks'
import { type AutopilotLive } from '@/store/uiSlice'
import { selectLatestRunByTask, selectTagMap } from '@/store/selectors'
import type { Task } from '@/shared/types'
import { stopAutopilot } from '@/lib/autopilot'
import { failureForCard, formatElapsed, queuePosition } from '@/lib/autopilotUi'
import { useT } from '@/i18n'
import { daysFromToday, formatDay } from '@/shared/dates'
import { TodoCheckbox, PriorityFlag, ProgressRing } from './bits'
import { StagePill, TagMenuPill } from './taskRow/RowPills'
import { TaskRowActionsMenu, TaskRowContextMenuItems } from './taskRow/TaskRowMenu'
import { useTaskRowActions } from './taskRow/useTaskRowActions'

function DeadlineChip({ date, lang }: { date: string; lang: 'en' | 'zh' }) {
  const delta = daysFromToday(date)
  const tone = delta < 0 ? 'text-danger bg-danger/[0.09]' : delta === 0 ? 'text-warning bg-warning/10' : 'text-muted'
  return (
    <span className={cn('inline-flex h-[22px] items-center gap-1 rounded-md px-2 text-caption font-medium', tone)}>
      <CalendarDays className="size-3.5" />
      {formatDay(date, lang)}
    </span>
  )
}

/**
 * Stage 44 — what the autopilot is doing on this card, right now: who, for how
 * long, and the last tool call or status line it reported. The clock ticks
 * locally — the run itself does not dispatch once a second.
 */
function AutopilotStrip({ live, onStop }: { live: AutopilotLive; onStop: () => void }) {
  const { t } = useT()
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [live.startedAt])

  return (
    <div className="mt-1.5 flex items-center gap-1.5 rounded-md bg-accent/[0.07] px-2 py-1">
      <Loader2 className="size-3 shrink-0 animate-spin text-accent" />
      <span className="font-mono text-caption font-medium text-accent">{live.executor}</span>
      <span className="text-caption tabular-nums text-muted">{formatElapsed(now - live.startedAt)}</span>
      <span className="truncate text-caption text-muted">{t('autopilot.working')}</span>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onStop()
        }}
        title={t('autopilot.stopCard')}
        aria-label={t('autopilot.stopCard')}
        className="ml-auto grid size-4 place-items-center rounded text-muted transition-colors hover:bg-active hover:text-fg"
      >
        <Square className="size-2.5 fill-current" />
      </button>
    </div>
  )
}

function WhenChip({ when, lang }: { when: string; lang: 'en' | 'zh' }) {
  return (
    <span className="inline-flex h-[22px] items-center gap-1 rounded-md bg-hover px-2 text-caption font-medium text-muted">
      <CalendarDays className="size-3.5" />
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
  const { t, lang } = useT()
  const selectedId = useAppSelector((state) => state.ui.selectedTaskId)
  const tagMap = useAppSelector(selectTagMap)
  const project = useAppSelector((state) =>
    task.projectId ? (state.entities.projects.entities[task.projectId] ?? null) : null,
  )
  const queued = useAppSelector((state) =>
    task.projectId ? (state.ui.autopilotQueue[task.projectId] ?? []).includes(task.id) : false,
  )
  const queueIndex = useAppSelector((state) =>
    task.projectId ? queuePosition(state.ui.autopilotQueue[task.projectId], task.id) : null,
  )
  /** Stage 44 — the live line the running card shows (executor · time · activity). */
  const live = useAppSelector((state) =>
    task.projectId ? (state.ui.autopilotLive[task.projectId] ?? null) : null,
  )
  const running = live?.taskId === task.id ? live : null
  const failure = useAppSelector((state) => state.ui.autopilotFailures[task.id] ?? null)
  const latestRun = useAppSelector((state) => selectLatestRunByTask(state).get(task.id) ?? null)
  const stopped = failureForCard({ stage: task.stage, reviewAt: task.reviewAt, failure })
  // A card that stopped keeps the run's own reason; the toast is long gone.
  const stoppedReason = stopped ?? failureForCard({ stage: task.stage, reviewAt: task.reviewAt, failure: latestRun?.error ?? null })
  const selected = selectedId === task.id
  const actions = useTaskRowActions(task, project, selected)
  const done = actions.done
  const checklistDone = task.checklist.filter((item) => item.done).length
  const tags = task.tagIds.map((id) => tagMap.get(id)).filter(Boolean)

  const quickActions = (withPin: boolean) => (
    <>
      {task.reviewAt ? (
        <span className="mr-0.5 rounded-full bg-warning/15 px-1.5 text-caption font-medium text-warning">
          {t('task.reviewBadge')}
        </span>
      ) : null}
      <button
        type="button"
        className={cn(ICON_BTN, 'hover:bg-active')}
        aria-label={t('task.copyUri')}
        title={t('task.copyUri')}
        onClick={(event) => {
          event.stopPropagation()
          actions.copyUri()
        }}
      >
        <Copy className="size-3.5" />
      </button>
      {withPin ? (
        <button
          type="button"
          className={cn(ICON_BTN, 'hover:bg-active', task.pinned && 'text-accent')}
          aria-label={task.pinned ? t('task.unpin') : t('task.pin')}
          title={task.pinned ? t('task.unpin') : t('task.pin')}
          onClick={(event) => {
            event.stopPropagation()
            actions.togglePin()
          }}
        >
          <Pin className="size-3.5" />
        </button>
      ) : null}
    </>
  )

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <div
          onClick={actions.select}
          className={cn(
            'group relative flex min-h-[46px] cursor-default items-start gap-3 rounded-xl border px-3.5 py-2.5 text-left outline-none transition-[background-color,border-color,box-shadow,opacity] duration-150',
            selected
              ? 'border-accent/35 bg-accent-soft shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_12%,transparent)]'
              : 'border-transparent hover:border-line hover:bg-hover',
            done && 'opacity-55',
          )}
        >
          <TodoCheckbox
            checked={done}
            priority={task.priority}
            onToggle={actions.toggleComplete}
          />

          <div className="min-w-0 flex-1 pt-px">
            <div className="flex items-center gap-1.5">
              <PriorityFlag value={task.priority} />
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  actions.select()
                }}
                className={cn(
                  'min-w-0 text-left text-title font-medium tracking-[-0.012em]',
                  // `display` is set explicitly: the clamp only works on a
                  // -webkit-box, and something else in the app's CSS resets it.
                  compact ? 'line-clamp-3 [display:-webkit-box]' : 'truncate',
                  done && 'line-through decoration-1',
                )}
              >
                {task.title}
              </button>
              {queued ? (
                <span
                  className="inline-flex shrink-0 items-center rounded-full bg-accent/15 px-1.5 text-caption font-medium text-accent"
                  title={t('autopilot.queued')}
                >
                  {queueIndex ? t('autopilot.queuedAt', { n: queueIndex }) : t('autopilot.queuedBadge')}
                </span>
              ) : null}
              {task.pinned ? (
                <Pin className="size-3 shrink-0 text-accent" aria-label={t('task.pinned')} />
              ) : null}
              {task.repeat ? <Repeat2 className="size-3 shrink-0 text-muted" /> : null}
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-meta text-muted">
              <StagePill task={task} />
              {showProject && projectTitle ? (
                <span className="inline-flex items-center gap-1">
                  <span className="size-[6px] rounded-full" style={{ backgroundColor: projectColor ?? '#8e8e93' }} />
                  {projectTitle}
                </span>
              ) : null}
              {task.when && task.when !== 'someday' && !hideWhen ? <WhenChip when={task.when} lang={lang} /> : null}
              {task.when === 'someday' ? <span className="text-caption text-muted">{t('task.someday')}</span> : null}
              {task.deadline ? <DeadlineChip date={task.deadline} lang={lang} /> : null}
              {task.notes ? <AlignLeft className="size-3" /> : null}
              {task.checklist.length > 0 ? (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <ProgressRing done={checklistDone} total={task.checklist.length} />
                  {checklistDone}/{task.checklist.length}
                </span>
              ) : null}
              {tags.map((tag) => (tag ? <TagMenuPill key={tag.id} task={task} tag={tag} /> : null))}
            </div>

            {running ? (
              <AutopilotStrip
                live={running}
                onStop={() => {
                  if (task.projectId) stopAutopilot(task.projectId)
                }}
              />
            ) : null}

            {!running && stoppedReason ? (
              <div
                className="mt-1 flex items-start gap-1 text-caption leading-[15px] text-danger"
                title={stoppedReason}
              >
                <AlertCircle className="mt-[1px] size-3 shrink-0" />
                <span className="line-clamp-2">{t('autopilot.stoppedBadge')} · {stoppedReason}</span>
              </div>
            ) : null}

            {/*
              A board card is ~250px wide: the hover actions used to sit beside
              the title and squeezed it into two short lines. They get their own
              row instead, so the title uses the full width of the card.
            */}
          </div>

          {compact ? null : (
            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              {quickActions(true)}
              <TaskRowActionsMenu task={task} actions={actions} />
            </div>
          )}
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={cn(MENU_SURFACE, 'min-w-[190px]')}>
          <TaskRowContextMenuItems task={task} actions={actions} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
})
