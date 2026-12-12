// Stage 45 — the agent lives in the dock.
//
// The board's card strip says "someone is on it"; the dock says "this is the
// someone". One resident icon, always there:
//
//   idle    → a quiet status dot; the panel lists what is bound and to which model
//   working → a pulsing ring around the icon; the panel shows the card being
//             worked on, its project, the elapsed time, the queue, and a
//             shortcut to open the task
//
// Hover opens the panel, a click pins it (otherwise the buttons inside would be
// unreachable: the pointer leaves the icon on the way up).
//
// Specifics stay in the task chat: this is presence, not a transcript.
import { useEffect, useRef, useState } from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { AlertCircle, Bot, CheckCircle2, ClipboardList, Copy, Loader2, Send, Sparkles, Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { entitiesActions } from '@/store/librarySlice'
import { parseExecutorId } from '@/shared/executor'
import { dockDropPlan, dockPanelClick, dockPanelOpen, formatElapsed, handOverProject } from '@/lib/autopilotUi'
import { maybeStartAutopilot, stopAutopilot } from '@/lib/autopilot'
import { makeTask } from '@/lib/tasks'
import { runDockCommand, type DockCommandId } from '@/lib/dockCommands'
import { MENU_ITEM, MENU_SURFACE } from '@/lib/styles'
import { useT } from '@/i18n'
import { seatInfo } from '@/lib/seats'
import { isDesktop } from '@/lib/bridge'
import type { SeatId } from '@/shared/seats'
import type { AgentModel, AgentProfile } from '@/shared/types'

/** `seat:pi` + its preferred model, or `agent:<id>` + the model it is bound to. */
function useModelLabel(input: {
  executor: string | undefined
  profiles: Record<string, AgentProfile | undefined>
  agentModels: Record<string, AgentModel | undefined>
  seatModels: Partial<Record<SeatId, string>>
}): string | null {
  const { t } = useT()
  const ref = parseExecutorId(input.executor)
  if (!ref) return null
  if (ref.kind === 'agent') {
    const profile = input.profiles[ref.target]
    const bound = profile?.modelId ?? null
    if (!bound) return profile ? ref.target : null
    return input.agentModels[bound]?.label ?? bound
  }
  const chosen = input.seatModels[ref.target as SeatId]
  return chosen ?? t('dockAgent.seatDefault', { seat: ref.target })
}

export function DockAgent() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [now, setNow] = useState(() => Date.now())
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [dropHover, setDropHover] = useState(false)
  /** Clicked shut; hover must not reopen it until the pointer leaves. */
  const [closed, setClosed] = useState(false)
  const inputOpen = useAppSelector((state) => state.ui.autopilotInputOpen)
  const open = dockPanelOpen({ hovered, pinned, inputOpen, closed })
  /** A card is being dragged somewhere: the dock leans in to catch it. */
  const draggedId = useAppSelector((state) => state.ui.draggingTaskId)
  const bubble = useAppSelector((state) => state.ui.autopilotBubble)
  const quick = useAppSelector((state) => state.ui.quickCommand)
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  /** Where a hand-over lands: the running card, then the open project, then the only one. */
  const view = useAppSelector((state) => state.ui.view)
  const tasks = useAppSelector((state) => state.entities.tasks.entities)

  const live = useAppSelector((state) => Object.values(state.ui.autopilotLive)[0] ?? null)
  const queued = useAppSelector((state) =>
    Object.values(state.ui.autopilotQueue).reduce((total, ids) => total + ids.length, 0),
  )
  const configs = useAppSelector((state) => state.ui.autopilotConfigs)
  const bound = Object.keys(configs).length
  const task = useAppSelector((state) =>
    live ? (state.entities.tasks.entities[live.taskId] ?? null) : null,
  )
  const project = useAppSelector((state) =>
    task?.projectId ? (state.entities.projects.entities[task.projectId] ?? null) : null,
  )
  /** An agent shares its model with the dock; a seat keeps one in its own prefs. */
  const profiles = useAppSelector((state) => state.entities.agents.entities)
  const agentModels = useAppSelector((state) => state.entities.agentModels.entities)
  const [seatModels, setSeatModels] = useState<Partial<Record<SeatId, string>>>({})

  useEffect(() => {
    if (!isDesktop) return
    void seatInfo()
      .then((state) => setSeatModels(state.models))
      .catch(() => setSeatModels({}))
  }, [])

  const model = useModelLabel({
    executor: project ? configs[project.id]?.executor : undefined,
    profiles,
    agentModels,
    seatModels,
  })

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [live?.startedAt])

  /** ⌘J asks for the input: pin the panel and put the caret in it. */
  useEffect(() => {
    if (!inputOpen) return
    const focus = setTimeout(() => inputRef.current?.focus(), 30)
    return () => clearTimeout(focus)
  }, [inputOpen])

  /** The bubble is a glance, not a notification centre: it fades on its own. */
  useEffect(() => {
    if (!bubble) return
    const timer = setTimeout(() => dispatch(uiActions.setAutopilotBubble(null)), 12_000)
    return () => clearTimeout(timer)
  }, [bubble, dispatch])

  const openBubbleTask = () => {
    if (!bubble) return
    dispatch(uiActions.setAutopilotBubble(null))
    dispatch(uiActions.selectTask(bubble.taskId))
    dispatch(uiActions.setDetailOpen(true))
  }

  const copyAnswer = () => {
    if (!quick?.text) return
    void navigator.clipboard.writeText(quick.text)
    dispatch(uiActions.showToast({ message: t('dockAgent.cmdCopied') }))
  }

  const openTask = () => {
    if (!live) return
    setPinned(false)
    dispatch(uiActions.selectTask(live.taskId))
    dispatch(uiActions.setDetailOpen(true))
  }

  const openAgents = () => {
    setPinned(false)
    dispatch(uiActions.setAgentsTab('agents'))
    dispatch(uiActions.setView({ kind: 'agents' }))
  }

  /**
   * Stage 46 — a sentence becomes a card in the project this agent is working
   * for (or the only bound project), already in Doing so the run starts.
   */
  const handOver = () => {
    const text = draft.trim()
    if (!text) return
    const bound = Object.keys(configs)
    const projectId = handOverProject({
      liveProjectId: task?.projectId ?? null,
      bubbleProjectId: (bubble?.taskId ? tasks[bubble.taskId]?.projectId : null) ?? null,
      viewProjectId: view.kind === 'project' ? (view.id ?? null) : null,
      bound,
    })
    if (!projectId) {
      dispatch(
        uiActions.showToast({
          message: bound.length > 1 ? t('dockAgent.pickProject') : t('dockAgent.refused'),
        }),
      )
      return
    }
    const card = makeTask({ title: text, projectId, stage: 'doing' })
    dispatch(entitiesActions.taskCreated(card))
    setDraft('')
    dispatch(uiActions.setAutopilotInputOpen(false))
    setPinned(false)
    dispatch(uiActions.showToast({ message: t('dockAgent.dropped', { title: card.title }) }))
    void maybeStartAutopilot(card.id)
  }

  const stopRun = () => {
    if (!task?.projectId) return
    stopAutopilot(task.projectId)
  }

  const hover = {
    onMouseEnter: () => setHovered(true),
    onMouseLeave: () => {
      setHovered(false)
      setClosed(false)
    },
  }

  /** One click opens and pins; another closes, even with the pointer still on the icon. */
  const toggle = () => {
    const next = dockPanelClick({ hovered, pinned, inputOpen, closed })
    setPinned(next.pinned)
    setClosed(next.closed)
    if (!next.inputOpen) dispatch(uiActions.setAutopilotInputOpen(false))
    if (next.closed) (document.activeElement as HTMLElement | null)?.blur?.()
  }

  /** Opened from the context menu or a shortcut: always reveal, never stay shut. */
  const reveal = () => {
    setClosed(false)
    setPinned(true)
  }

  /**
   * Stage 46 — drop a card on the dock and it is handed to this project's
   * executor: the same two calls the board's Doing column makes.
   */
  const dropCard = (event: React.DragEvent) => {
    event.preventDefault()
    setDropHover(false)
    const taskId = event.dataTransfer.getData('text/task-id') || draggedId
    if (!taskId) return
    const task = tasks[taskId]
    if (!task) return
    const binding = task.projectId ? configs[task.projectId] : undefined
    const plan = dockDropPlan({ stage: task.stage, hasBinding: Boolean(binding) })
    dispatch(uiActions.setDraggingTaskId(null))
    if (plan === 'refuse') {
      dispatch(uiActions.showToast({ message: t('dockAgent.refused') }))
      return
    }
    if (plan === 'start') dispatch(entitiesActions.taskStageChanged({ id: task.id, stage: 'doing' }))
    void maybeStartAutopilot(task.id)
    dispatch(uiActions.showToast({ message: t('dockAgent.dropped', { title: task.title }) }))
  }

  return (
    <ContextMenu.Root>
    <ContextMenu.Trigger asChild>
    <div
      className={cn('relative transition-transform duration-150', draggedId && 'scale-110')}
      {...hover}
      onDragOver={(event) => {
        if (!draggedId) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setDropHover(true)
        setHovered(false)
      }}
      onDragLeave={() => setDropHover(false)}
      onDrop={dropCard}
    >
      <button
        type="button"
        aria-label={t('dockAgent.label')}
        aria-expanded={open}
        onClick={toggle}
        className={cn(
          'relative flex size-[34px] items-center justify-center rounded-lg transition-[background-color,color,box-shadow] duration-150',
          live ? 'text-accent' : 'text-soft hover:bg-hover hover:text-fg',
          open && !live && 'bg-hover',
          draggedId &&
            'text-accent ring-2 ring-accent/35 ring-offset-2 ring-offset-panel shadow-[0_0_18px_color-mix(in_oklab,var(--accent)_45%,transparent)]',
          dropHover && 'bg-accent/[0.18] ring-accent',
        )}
      >
        {live ? (
          <span className="absolute inset-1 animate-ping rounded-full bg-accent/20 [animation-duration:2.4s]" />
        ) : null}
        <Bot className="relative size-[17px]" />
        <span
          className={cn(
            'absolute bottom-[6px] right-[6px] size-1.5 rounded-full ring-2 ring-[color-mix(in_oklab,var(--panel)_80%,transparent)]',
            live ? 'bg-warning' : 'bg-success/70',
          )}
        />
      </button>

      {bubble && !open && !draggedId ? (
        <div className="absolute bottom-full left-1/2 mb-2 w-60 -translate-x-1/2">
          <button
            type="button"
            onClick={openBubbleTask}
            className="flex w-full items-start gap-1.5 rounded-xl border border-line bg-panel/95 p-2 text-left shadow-xl backdrop-blur-xl transition-colors hover:bg-hover"
          >
            {bubble.ok ? (
              <CheckCircle2 className="mt-[1px] size-3.5 shrink-0 text-success" />
            ) : (
              <AlertCircle className="mt-[1px] size-3.5 shrink-0 text-danger" />
            )}
            <span className="min-w-0">
              <span className="block text-[11px] font-medium">
                {bubble.ok ? t('dockAgent.bubbleOk') : t('dockAgent.bubbleFailed')}
              </span>
              <span className="mt-0.5 block truncate text-[10.5px] text-muted" title={bubble.title}>
                {bubble.title}
              </span>
            </span>
          </button>
        </div>
      ) : null}

      {draggedId && !open ? (
        <div className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-accent px-2 py-[3px] text-[10.5px] font-medium text-accent-fg shadow-lg">
          {t('dockAgent.dropHint')}
        </div>
      ) : null}

      {open ? (
        <div
          role="dialog"
          aria-label={t('dockAgent.label')}
          className={cn(
            'absolute bottom-full left-1/2 z-50 mb-2 -translate-x-1/2 rounded-xl border border-line bg-panel/95 p-2.5 text-fg shadow-xl backdrop-blur-xl',
            quick ? 'w-72' : 'w-64',
          )}
        >
          <div className="flex items-center gap-1.5">
            {live ? (
              <Loader2 className="size-3 shrink-0 animate-spin text-accent" />
            ) : (
              <span className="size-1.5 rounded-full bg-success" />
            )}
            <span className="font-mono text-[11px] font-medium">
              {live?.executor ?? t('dockAgent.agent')}
            </span>
            <span className="text-[10.5px] text-muted">
              {live ? t('dockAgent.working') : t('dockAgent.idle')}
            </span>
            {live ? (
              <span className="ml-auto text-[10.5px] tabular-nums text-muted">
                {formatElapsed(now - live.startedAt)}
              </span>
            ) : null}
          </div>

          {live && task ? (
            <>
              <div className="mt-1.5 line-clamp-2 text-[12px] leading-[17px]" title={task.title}>
                {task.title}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-muted">
                {project ? (
                  <>
                    <span
                      className="size-[6px] shrink-0 rounded-full"
                      style={{ backgroundColor: project.color ?? '#8e8e93' }}
                    />
                    <span className="truncate">{project.title}</span>
                  </>
                ) : null}
                {queued > 0 ? (
                  <span className="ml-auto shrink-0">{t('dockAgent.queue', { n: queued })}</span>
                ) : null}
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={openTask}
                  className="rounded-md bg-hover px-2 py-[3px] text-[11px] text-fg transition-colors hover:bg-active"
                >
                  {t('dockAgent.openTask')}
                </button>
                {model ? (
                  <span className="truncate text-[10.5px] text-muted" title={model}>
                    {t('dockAgent.model', { model })}
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1.5 text-[10.5px] leading-[15px] text-muted">
                {bound > 0 ? t('dockAgent.bound', { n: bound }) : t('dockAgent.noBinding')}
                {queued > 0 ? ` · ${t('dockAgent.queue', { n: queued })}` : ''}
              </div>
              <button
                type="button"
                onClick={openAgents}
                className="mt-2 rounded-md bg-hover px-2 py-[3px] text-[11px] text-fg transition-colors hover:bg-active"
              >
                {t('dockAgent.openAgents')}
              </button>
            </>
          )}

          {quick ? (
            <div className="mt-2 border-t border-line/70 pt-2">
              <div className="flex items-center gap-1 text-[10.5px] text-muted">
                {quick.status === 'running' ? (
                  <Loader2 className="size-2.5 shrink-0 animate-spin" />
                ) : null}
                <span className="truncate">{t(`dockAgent.cmd.${quick.id}`)}</span>
                {quick.status === 'running' ? (
                  <span className="truncate text-muted/70">{t('dockAgent.cmdRunning')}</span>
                ) : null}
                {quick.text ? (
                  <button
                    type="button"
                    onClick={copyAnswer}
                    title={t('dockAgent.cmdCopy')}
                    aria-label={t('dockAgent.cmdCopy')}
                    className="ml-auto grid size-4 place-items-center rounded text-muted transition-colors hover:bg-hover hover:text-fg"
                  >
                    <Copy className="size-2.5" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void runDockCommand(quick.id)}
                  title={t('dockAgent.cmdAgain')}
                  aria-label={t('dockAgent.cmdAgain')}
                  className={cn(
                    'grid size-4 place-items-center rounded text-muted transition-colors hover:bg-hover hover:text-fg',
                    !quick.text && 'ml-auto',
                  )}
                >
                  <Sparkles className="size-2.5" />
                </button>
              </div>
              {quick.error ? (
                <div className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap text-[10.5px] leading-[15px] text-danger">
                  {quick.error}
                </div>
              ) : null}
              {quick.text ? (
                <div className="mt-1 max-h-44 overflow-y-auto whitespace-pre-wrap text-[11px] leading-[16px]">
                  {quick.text}
                </div>
              ) : null}
            </div>
          ) : null}

          {pinned || inputOpen ? (
            <div className="mt-2 flex items-center gap-1 border-t border-line/70 pt-2">
              <input
                ref={inputRef}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    handOver()
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    dispatch(uiActions.setAutopilotInputOpen(false))
                    setPinned(false)
                    setClosed(true)
                  }
                }}
                placeholder={t('dockAgent.inputPlaceholder')}
                aria-label={t('dockAgent.inputTitle')}
                className="h-6 min-w-0 flex-1 rounded-md border border-line bg-panel px-1.5 text-[11px] text-fg outline-none placeholder:text-muted/70 focus:border-accent/50"
              />
              <button
                type="button"
                onClick={handOver}
                disabled={!draft.trim()}
                aria-label={t('dockAgent.inputTitle')}
                className="grid size-6 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
              >
                <Send className="size-3" />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
    </ContextMenu.Trigger>
    <ContextMenu.Portal>
      <ContextMenu.Content className={cn(MENU_SURFACE, 'w-52 p-1')}>
        {live && task ? (
          <ContextMenu.Item className={MENU_ITEM} onSelect={openTask}>
            <Bot className="size-3.5 text-muted" /> {t('dockAgent.openTask')}
          </ContextMenu.Item>
        ) : null}
        {live && task?.projectId ? (
          <ContextMenu.Item className={MENU_ITEM} onSelect={stopRun}>
            <Square className="size-3 text-muted" /> {t('autopilot.stopCard')}
          </ContextMenu.Item>
        ) : null}
        <ContextMenu.Item
          className={MENU_ITEM}
          onSelect={() => {
            reveal()
            dispatch(uiActions.setAutopilotInputOpen(true))
          }}
        >
          <Send className="size-3.5 text-muted" /> {t('dockAgent.inputTitle')}
        </ContextMenu.Item>
        <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
        {(['overdue', 'tomorrow'] as DockCommandId[]).map((id) => (
          <ContextMenu.Item
            key={id}
            className={MENU_ITEM}
            onSelect={() => {
              reveal()
              void runDockCommand(id)
            }}
          >
            {id === 'overdue' ? (
              <ClipboardList className="size-3.5 text-muted" />
            ) : (
              <Sparkles className="size-3.5 text-muted" />
            )}
            {t(`dockAgent.cmd.${id}`)}
          </ContextMenu.Item>
        ))}
        <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
        <ContextMenu.Item className={MENU_ITEM} onSelect={openAgents}>
          <Bot className="size-3.5 text-muted" /> {t('dockAgent.openAgents')}
        </ContextMenu.Item>
      </ContextMenu.Content>
    </ContextMenu.Portal>
  </ContextMenu.Root>
  )
}
