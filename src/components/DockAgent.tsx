// P0 — the dock agent is also the global assistant entry.
//
// One resident icon: the panel shows autopilot presence, context chips, the
// global assistant's answer/action cards, quick prompts and a one-line input.
// Project work runs through pi cards; this is the app-level concierge (⌘J).
import { useEffect, useState } from 'react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { AlertCircle, Bot, CheckCircle2, ClipboardList, Send, Sparkles, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { entitiesActions } from '@/store/librarySlice'
import { dockDropPlan, dockPanelClick, dockPanelOpen, handOverProject } from '@/lib/autopilotUi'
import { maybeStartAutopilot, stopAutopilot } from '@/lib/autopilot'
import { makeTask } from '@/lib/tasks'
import { askAssistant } from '@/lib/assistant'
import { dismissAssistantSuggestion, openAssistantSuggestion } from '@/lib/proactive'
import { MENU_ITEM, MENU_SURFACE } from '@/lib/styles'
import { useT } from '@/i18n'
import { AssistantPanel } from './assistant/AssistantPanel'

export function DockAgent() {
  const dispatch = useAppDispatch()
  const { t } = useT()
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
  const suggestion = useAppSelector((state) => state.ui.assistantSuggestion)
  const [draft, setDraft] = useState('')
  const [focusRequest, setFocusRequest] = useState(0)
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
  /** The bubble is a glance, not a notification centre: it fades on its own. */
  useEffect(() => {
    if (!bubble) return
    const timer = setTimeout(() => dispatch(uiActions.setAutopilotBubble(null)), 12_000)
    return () => clearTimeout(timer)
  }, [bubble, dispatch])

  /** 「发给 pi」只预填并聚焦草稿；不发送、不派单、不写任何任务。 */
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail
      if (typeof detail !== 'string') return
      setDraft(detail)
      setClosed(false)
      setPinned(true)
      dispatch(uiActions.setAutopilotInputOpen(true))
      setFocusRequest((count) => count + 1)
    }
    window.addEventListener('todo:assistant-draft', handler)
    return () => window.removeEventListener('todo:assistant-draft', handler)
  }, [dispatch])

  const openBubbleTask = () => {
    if (!bubble) return
    dispatch(uiActions.setAutopilotBubble(null))
    dispatch(uiActions.selectTask(bubble.taskId))
    dispatch(uiActions.setDetailOpen(true))
  }

  const openSuggestion = () => {
    openAssistantSuggestion()
  }

  const openTask = () => {
    if (!live) return
    setPinned(false)
    dispatch(uiActions.selectTask(live.taskId))
    dispatch(uiActions.setDetailOpen(true))
  }

  const openAgentSettings = () => {
    setPinned(false)
    dispatch(uiActions.openSettings('agent'))
  }

  /**
   * Stage 46 — a sentence becomes a card in the project this agent is working
   * for (or the only bound project), already in Doing so the run starts.
   */
  const handOver = () => {
    const text = draft.trim()
    if (!text) return
    const projectId = handOverProject({
      liveProjectId: task?.projectId ?? null,
      bubbleProjectId: (bubble?.taskId ? tasks[bubble.taskId]?.projectId : null) ?? null,
      viewProjectId: view.kind === 'project' ? (view.id ?? null) : null,
      bound: Object.keys(configs),
    })
    if (!projectId) {
      dispatch(
        uiActions.showToast({
          message: bound > 1 ? t('dockAgent.pickProject') : t('dockAgent.refused'),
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

  const dismiss = () => {
    dispatch(uiActions.setAutopilotInputOpen(false))
    setPinned(false)
    setClosed(true)
    ;(document.activeElement as HTMLElement | null)?.blur?.()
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
            aria-label={t('assistant.title')}
            aria-expanded={open}
            onClick={toggle}
            className={cn(
              'relative flex size-10 items-center justify-center rounded-xl transition-[background-color,color,box-shadow] duration-150',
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
            <Bot className="relative size-[19px]" />
            <span
              className={cn(
                'absolute bottom-[6px] right-[6px] size-1.5 rounded-full ring-2 ring-[color-mix(in_oklab,var(--panel)_80%,transparent)]',
                live ? 'bg-warning' : 'bg-success/70',
              )}
            />
          </button>

          {suggestion && !open && !draggedId ? (
            <div className="absolute bottom-full left-1/2 mb-2 w-64 -translate-x-1/2">
              <div className="flex items-start gap-1 rounded-xl border border-accent/25 bg-panel/95 p-1.5 shadow-xl backdrop-blur-xl">
                <button
                  type="button"
                  onClick={openSuggestion}
                  className="flex min-w-0 flex-1 items-start gap-1.5 rounded-lg p-1 text-left transition-colors hover:bg-hover"
                >
                  <Sparkles className="mt-[1px] size-3.5 shrink-0 text-accent" />
                  <span className="min-w-0">
                    <span className="block text-caption font-medium">{suggestion.title}</span>
                    <span className="mt-0.5 line-clamp-2 block text-caption leading-[14px] text-muted">
                      {suggestion.detail}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => dismissAssistantSuggestion()}
                  aria-label={t('common.dismiss')}
                  className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg"
                >
                  <X className="size-2.5" />
                </button>
              </div>
            </div>
          ) : bubble && !open && !draggedId ? (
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
                  <span className="block text-caption font-medium">
                    {bubble.ok ? t('dockAgent.bubbleOk') : t('dockAgent.bubbleFailed')}
                  </span>
                  <span className="mt-0.5 block truncate text-caption text-muted" title={bubble.title}>
                    {bubble.title}
                  </span>
                </span>
              </button>
            </div>
          ) : null}

          {draggedId && !open ? (
            <div className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-accent px-2 py-[3px] text-caption font-medium text-accent-fg shadow-lg">
              {t('dockAgent.dropHint')}
            </div>
          ) : null}

          {open ? (
            <AssistantPanel
              draft={draft}
              onDraftChange={setDraft}
              onHandOver={handOver}
              onDismiss={dismiss}
              inputOpen={inputOpen}
              focusRequest={focusRequest}
              live={live}
              task={task}
              project={project}
              queued={queued}
              bound={bound}
              onOpenTask={openTask}
              onStopRun={stopRun}
              onOpenSettings={openAgentSettings}
            />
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
          <ContextMenu.Item
            className={MENU_ITEM}
            onSelect={() => {
              reveal()
              void askAssistant(t('dockAgent.cmd.overdue'))
            }}
          >
            <ClipboardList className="size-3.5 text-muted" /> {t('dockAgent.cmd.overdue')}
          </ContextMenu.Item>
          <ContextMenu.Item
            className={MENU_ITEM}
            onSelect={() => {
              reveal()
              void askAssistant(t('dockAgent.cmd.tomorrow'))
            }}
          >
            <Sparkles className="size-3.5 text-muted" /> {t('dockAgent.cmd.tomorrow')}
          </ContextMenu.Item>
          <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
          <ContextMenu.Item className={MENU_ITEM} onSelect={openAgentSettings}>
            <Bot className="size-3.5 text-muted" /> {t('dockAgent.openAgents')}
          </ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}
