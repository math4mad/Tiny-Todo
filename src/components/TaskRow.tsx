import { memo, useEffect, useState } from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { AlertCircle, AlignLeft, AtSign, CalendarDays, Check, Copy, Link2, Loader2, MessageSquare, MoreHorizontal, Pin, PinOff, Repeat2, RotateCcw, Sparkles, Square, Trash2, CheckCircle2, Circle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ICON_BTN, MENU_ITEM, MENU_ITEM_DANGER, MENU_SURFACE } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions, type AutopilotLive } from '@/store/uiSlice'
import { selectLatestRunByTask, selectTagMap } from '@/store/selectors'
import type { Task } from '@/shared/types'
import { taskUri } from '@/shared/uri'
import { seatInfo } from '@/lib/seats'
import { autopilotLabel, maybeStartAutopilot, stopAutopilot } from '@/lib/autopilot'
import { failureForCard, formatElapsed, queuePosition } from '@/lib/autopilotUi'
import { useT } from '@/i18n'
import { referenceToChat } from '@/hooks/useChatContextActions'
import { taskChatContextRef } from '@/shared/chatContext'
import { call, isDesktop } from '@/lib/bridge'
import { dayKey, daysFromToday, formatDay } from '@/shared/dates'
import { TodoCheckbox, PriorityFlag, ProgressRing } from './bits'
import { StagePill, TagMenuPill } from './taskRow/RowPills'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

function DeadlineChip({ date, lang }: { date: string; lang: 'en' | 'zh' }) {
  const delta = daysFromToday(date)
  const tone = delta < 0 ? 'text-danger bg-danger/[0.09]' : delta === 0 ? 'text-warning bg-warning/10' : 'text-muted'
  return (
    <span className={cn('inline-flex h-[20px] items-center gap-1 rounded-md px-1.5 text-[11px] font-medium', tone)}>
      <CalendarDays className="size-3" />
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
      <span className="font-mono text-[10.5px] font-medium text-accent">{live.executor}</span>
      <span className="text-[10.5px] tabular-nums text-muted">{formatElapsed(now - live.startedAt)}</span>
      <span className="truncate text-[10.5px] text-muted">{t('autopilot.working')}</span>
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
  const done = task.status !== 'open'
  const checklistDone = task.checklist.filter((item) => item.done).length
  const tags = task.tagIds.map((id) => tagMap.get(id)).filter(Boolean)
  const [starting, setStarting] = useState(false)

  const select = () => {
    dispatch(uiActions.selectTask(task.id))
    dispatch(uiActions.setDetailOpen(true))
  }

  /**
   * Board card `@` — hand this card to TRAECLI, which works in the project's
   * local repo. The backend writes both chat messages, so opening the to-do
   * shows the request immediately and the reply when the run lands.
   */
  const runTrae = () => {
    if (starting) return
    if (!isDesktop) {
      dispatch(uiActions.showToast({ message: t('task.runTraeDesktopOnly') }))
      return
    }
    setStarting(true)
    void call<{ ok: boolean; error?: string }>('trae:exec', { taskId: task.id })
      .then((result) => {
        if (!result?.ok) {
          dispatch(
            uiActions.showToast({
              message: t('task.runTraeFailed', { error: result?.error ?? 'unknown' }),
            }),
          )
          return
        }
        dispatch(uiActions.showToast({ message: t('task.runTraeStarted', { title: task.title }) }))
      })
      .catch((error: unknown) => {
        dispatch(
          uiActions.showToast({
            message: t('task.runTraeFailed', {
              error: error instanceof Error ? error.message : String(error),
            }),
          }),
        )
      })
      .finally(() => setStarting(false))
  }

  const remove = () => {
    dispatch(entitiesActions.taskDeleted(task.id))
    dispatch(uiActions.showToast({ message: t('task.deleted', { title: task.title }), taskId: task.id }))
    if (selected) dispatch(uiActions.selectTask(null))
  }

  const schedule = (when: string | null) => {
    dispatch(entitiesActions.taskUpdated({ id: task.id, patch: { when } }))
  }

  /** Stage 32 — the to-do's own URI, on the clipboard. */
  const copyUri = () => {
    const uri = taskUri(project, task.id)
    void navigator.clipboard.writeText(uri)
    dispatch(uiActions.showToast({ message: t('task.linkCopied', { uri }) }))
  }

  /** Stage 48 — the card as a pasteable link: `[title](tiny-todo://…)`. */
  const copyMarkdownLink = () => {
    const label = task.title.replace(/\]/g, '\\]')
    const text = `[${label}](${taskUri(project, task.id)})`
    void navigator.clipboard.writeText(text)
    dispatch(uiActions.showToast({ message: t('task.linkCopied', { uri: text }) }))
  }

  /**
   * Stage 32 — jump to the project chat with this URI already in the box.
   *
   * Prefixed with the seat the project actually has: `@pi` when pi is attached,
   * otherwise `@opencode`, otherwise `@pi` (the chat will then explain that the
   * seat has to be switched on). The prefix is plain text either way, so it can
   * be swapped or deleted before sending.
   */
  const openChat = async () => {
    if (!project) {
      dispatch(uiActions.showToast({ message: t('task.chatNeedsProject') }))
      return
    }
    const uri = taskUri(project, task.id)
    let seat: 'pi' | 'opencode' = 'pi'
    try {
      const info = await seatInfo()
      const attached = info.attached[project.id] ?? []
      if (!attached.includes('pi') && attached.includes('opencode')) seat = 'opencode'
    } catch {
      // no probe: keep the default seat
    }
    dispatch(uiActions.openProjectChat({ projectId: project.id, text: `@${seat} ${uri} ` }))
  }

  const quickActions = (withPin: boolean) => (
    <>
      {task.reviewAt ? (
        <span className="mr-0.5 rounded-full bg-warning/15 px-1.5 text-[10px] font-medium text-warning">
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
          copyUri()
        }}
      >
        <Copy className="size-3.5" />
      </button>
      <button
        type="button"
        className={cn(ICON_BTN, 'hover:bg-active')}
        aria-label={t('task.openChat')}
        title={t('task.openChat')}
        onClick={(event) => {
          event.stopPropagation()
          openChat()
        }}
      >
        <MessageSquare className="size-3.5" />
      </button>
      {withPin ? (
        <button
          type="button"
          className={cn(ICON_BTN, 'hover:bg-active', task.pinned && 'text-accent')}
          aria-label={task.pinned ? t('task.unpin') : t('task.pin')}
          title={task.pinned ? t('task.unpin') : t('task.pin')}
          onClick={(event) => {
            event.stopPropagation()
            dispatch(entitiesActions.taskUpdated({ id: task.id, patch: { pinned: !task.pinned } }))
          }}
        >
          <Pin className="size-3.5" />
        </button>
      ) : null}
    </>
  )

  // Stage 39 / 44 — the same start as dragging into Doing, from the card's menu.
  // Read from the store so binding the project makes the item appear right away.
  const autopilot = useAppSelector((state) =>
    task.projectId ? (state.ui.autopilotConfigs[task.projectId] ?? null) : null,
  )

  const startAutopilot = () => {
    dispatch(entitiesActions.taskStageChanged({ id: task.id, stage: 'doing' }))
    void maybeStartAutopilot(task.id)
  }

  const menuItems = (
    <>
      {autopilot && !task.reviewAt && task.stage !== 'doing' ? (
        <ContextMenu.Item className={MENU_ITEM} onSelect={startAutopilot}>
          <Sparkles className="size-3.5 text-muted" /> {t('task.startAutopilot', { executor: autopilotLabel(task.projectId) ?? autopilot.executor })}
        </ContextMenu.Item>
      ) : null}
      <ContextMenu.Item
        className={MENU_ITEM}
        onSelect={() => dispatch(entitiesActions.taskCompletionToggled(task.id))}
      >
        {done ? <Circle className="size-3.5 text-muted" /> : <CheckCircle2 className="size-3.5 text-muted" />}
        {done ? t('task.incomplete') : t('task.complete')}
      </ContextMenu.Item>
      <ContextMenu.Item
        className={MENU_ITEM}
        onSelect={() =>
          dispatch(entitiesActions.taskUpdated({ id: task.id, patch: { pinned: !task.pinned } }))
        }
      >
        {task.pinned ? <PinOff className="size-3.5 text-muted" /> : <Pin className="size-3.5 text-muted" />}
        {task.pinned ? t('task.unpin') : t('task.pin')}
      </ContextMenu.Item>
      {task.reviewAt ? (
        <>
          <ContextMenu.Item
            className={MENU_ITEM}
            onSelect={() => dispatch(entitiesActions.taskReviewResolved({ id: task.id, accept: true }))}
          >
            <Check className="size-3.5 text-muted" /> {t('task.reviewAccept')}
          </ContextMenu.Item>
          <ContextMenu.Item
            className={MENU_ITEM}
            // Stage 53 — 退回必须写原因，所以从卡片菜单直接进详情，在那里填。
            onSelect={select}
          >
            <RotateCcw className="size-3.5 text-muted" /> {t('task.reviewBack')}
          </ContextMenu.Item>
        </>
      ) : (
        <ContextMenu.Item
          className={MENU_ITEM}
          onSelect={() => dispatch(entitiesActions.taskReviewRequested(task.id))}
        >
          <CheckCircle2 className="size-3.5 text-muted" /> {t('task.requestReview')}
        </ContextMenu.Item>
      )}
      <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
      <ContextMenu.Item
        className={MENU_ITEM}
        onSelect={() => schedule(dayKey())}
      >
        {t('task.scheduleToday')}
      </ContextMenu.Item>
      <ContextMenu.Item
        className={MENU_ITEM}
        onSelect={() => schedule(dayKey(new Date(Date.now() + 86_400_000)))}
      >
        {t('task.scheduleTomorrow')}
      </ContextMenu.Item>
      <ContextMenu.Item
        className={MENU_ITEM}
        onSelect={() => schedule('someday')}
      >
        {t('task.moveSomeday')}
      </ContextMenu.Item>
      <ContextMenu.Item
        className={MENU_ITEM}
        onSelect={() => schedule(null)}
      >
        {t('task.clearSchedule')}
      </ContextMenu.Item>
      <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
      <ContextMenu.Item className={MENU_ITEM} onSelect={copyMarkdownLink}>
        <Link2 className="size-3.5" /> {t('task.copyLinkMarkdown')}
      </ContextMenu.Item>
      <ContextMenu.Item
        className={MENU_ITEM}
        onSelect={() => {
          const uri = taskUri(project, task.id)
          void navigator.clipboard.writeText(uri)
          dispatch(uiActions.showToast({ message: t('task.linkCopied', { uri }) }))
        }}
      >
        <Copy className="size-3.5" /> {t('task.copyLink')}
      </ContextMenu.Item>
      <ContextMenu.Item className={MENU_ITEM} onSelect={() => referenceToChat(dispatch, taskChatContextRef(task, project), project ? { projectId: project.id } : { taskId: task.id }, t('chat.contextAdded'))}>
        <MessageSquare className="size-3.5" /> {t('task.referenceChat')}
      </ContextMenu.Item>
      <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
      <ContextMenu.Item
        className={MENU_ITEM_DANGER}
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
            'group relative flex cursor-default items-start gap-3 rounded-md px-3 py-[8px] text-left outline-none transition-[background-color,box-shadow,opacity] duration-150',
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
                  className="inline-flex shrink-0 items-center rounded-full bg-accent/15 px-1.5 text-[10px] font-medium text-accent"
                  title={t('autopilot.queued')}
                >
                  {queueIndex ? t('autopilot.queuedAt', { n: queueIndex }) : t('autopilot.queuedBadge')}
                </span>
              ) : null}
              {task.pinned ? (
                <Pin className="size-3 shrink-0 text-accent/80" aria-label={t('task.pinned')} />
              ) : null}
              {task.repeat ? <Repeat2 className="size-3 shrink-0 text-muted" /> : null}
            </div>

            <div className="mt-[2px] flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted/90">
              <StagePill task={task} />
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
                className="mt-1 flex items-start gap-1 text-[10.5px] leading-[15px] text-danger"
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
            {compact ? (
              <div className="mt-1 flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                {quickActions(false)}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className={cn(ICON_BTN, 'hover:bg-active')}
                      aria-label={t('task.runTrae')}
                      title={t('task.runTrae')}
                      onClick={(event) => event.stopPropagation()}
                      disabled={starting}
                    >
                      {starting ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <AtSign className="size-3.5" />
                      )}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={runTrae}>
                      <AtSign className="size-3.5" /> {t('task.runTrae')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : null}
          </div>

          {compact ? null : (
            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              {quickActions(true)}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className={cn(ICON_BTN, 'hover:bg-active')}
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
        <ContextMenu.Content className={cn(MENU_SURFACE, 'min-w-[190px]')}>
          {menuItems}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
})
