import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, AtSign, Bot, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import {
  selectAgents,
  selectChatMessagesForProject,
  selectChatMessagesForTask,
  selectProjectById,
  selectTaskById,
} from '@/store/selectors'
import type { ChatAction, ChatMessage } from '@/shared/types'
import { projectUri, taskUri } from '@/shared/uri'
import { makeChatMessage, makeMemo, makeTask } from '@/lib/tasks'
import { isDesktop, sendChat } from '@/lib/bridge'
import { Button } from '../ui/button'
import { onSeatEvent, respondSeat, sendSeatMessage } from '@/lib/seatChat'
import { seatInfo } from '@/lib/seats'
import { parseSeatMention, seatMentions, threadKeyFor, threadKeyWithSeat } from '@/shared/seatChat'
import { seatStatus, type SeatState } from '@/shared/seats'
import { refreshFromServer } from '@/lib/sync'
import { useT, type MessageKey } from '@/i18n'
import { ChatComposer } from './ChatComposer'
import { ChatMessageItem } from './ChatMessageItem'

/**
 * The to-do's conversation with an agent. Messages are persisted in the shared
 * library (so every device sees one thread); an @mention asks the built-in
 * agents to reply through `/api/chat/send`, and an agent may attach an action
 * the user can apply in one click.
 */
export type ChatScope =
  | { kind: 'task'; taskId: string; projectId: string | null }
  | { kind: 'project'; projectId: string }

const SUGGESTIONS: Record<ChatScope['kind'], MessageKey[]> = {
  task: ['chat.suggest.summary', 'chat.suggest.subtasks', 'chat.suggest.next'],
  project: ['chat.suggest.projectSummary', 'chat.suggest.projectRisks', 'chat.suggest.projectNext'],
}

export function ChatThread({ scope, tall = false }: { scope: ChatScope; tall?: boolean }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const task = useAppSelector((state) =>
    scope.kind === 'task' ? selectTaskById(state, scope.taskId) : null,
  )
  const project = useAppSelector((state) => selectProjectById(state, scope.projectId))
  const messages = useAppSelector((state) =>
    scope.kind === 'task'
      ? selectChatMessagesForTask(state, scope.taskId)
      : selectChatMessagesForProject(state, scope.projectId),
  )
  const agents = useAppSelector(selectAgents)
  const scopeKey = scope.kind === 'task' ? scope.taskId : scope.projectId
  const scopeTaskId = scope.kind === 'task' ? scope.taskId : null
  const enabledAgents = useMemo(() => agents.filter((agent) => agent.enabled), [agents])
  const [draft, setDraft] = useState('')
  const [thinking, setThinking] = useState(false)
  const [applied, setApplied] = useState<Set<string>>(new Set())
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const [newIds, setNewIds] = useState<Set<string>>(new Set())
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([])
  const [atBottom, setAtBottom] = useState(true)
  // Stage 31 (S2) — a seat answer streams in here, not in the library: one save
  // per reply instead of one per token.
  const [, setSeatState] = useState<SeatState | null>(null)
  const prelude = useAppSelector((state) => state.ui.chatPrelude)
  const [streaming, setStreaming] = useState<{
    runId: string
    seat: string
    threadKey: string
    text: string
    tools: { name: string; status: 'start' | 'end' | 'error'; summary: string }[]
    permission: { requestId: string; title: string; message: string } | null
  } | null>(null)
  const streamingRef = useRef<{ runId: string; seat: string; threadKey: string; text: string } | null>(
    null,
  )
  const listRef = useRef<HTMLDivElement>(null)
  const knownCount = useRef(0)
  const readMarked = useRef('')

  // Stage 32 — a to-do card hands its URI here: put it in the box once.
  useEffect(() => {
    if (!prelude) return
    const key = scope.kind === 'task' ? `task:${scope.taskId}` : `project:${scope.projectId}`
    if (prelude.key !== key) return
    // Consumed after the render that delivered it, not during that pass.
    void (async () => {
      setDraft(prelude.text)
      dispatch(uiActions.chatPreludeTaken())
    })()
  }, [prelude, scope, dispatch])

  // Which seats this project has attached (the chip decides that).
  useEffect(() => {
    if (!isDesktop || !project?.id) return
    let live = true
    void seatInfo().then((next) => {
      if (live) setSeatState(next)
    })
    return () => {
      live = false
    }
  }, [project?.id])

  // Stage 31 (S2) — the seat streams its answer as events; the finished text is
  // written once, when the run reports `done`.
  useEffect(() => {
    return onSeatEvent((event) => {
      const current = streamingRef.current
      if (!current || current.runId !== event.runId) return
      if (event.kind === 'delta') {
        streamingRef.current = { ...current, text: current.text + event.text }
        setStreaming((state) => (state ? { ...state, text: state.text + event.text } : state))
        return
      }
      if (event.kind === 'permission') {
        setStreaming((state) =>
          state
            ? {
                ...state,
                permission: {
                  requestId: event.requestId,
                  title: event.title,
                  message: event.message,
                },
              }
            : state,
        )
        return
      }
      if (event.kind === 'tool') {
        setStreaming((state) =>
          state ? { ...state, tools: [...state.tools, { name: event.name, status: event.status, summary: event.summary }] } : state,
        )
        return
      }
      if (event.kind === 'error') {
        streamingRef.current = null
        setStreaming(null)
        dispatch(uiActions.showToast({ message: t('chat.seatFailed', { error: event.message }) }))
        return
      }
      if (event.kind === 'done') {
        const text = event.text.trim() || t('chat.seatEmpty')
        dispatch(
          entitiesActions.chatMessageCreated(
            makeChatMessage({
              taskId: scopeTaskId,
              projectId: scope.projectId ?? null,
              sender: 'agent',
              content: text,
              agentName: current.seat,
              meta: { seat: current.seat, sessionId: event.sessionId ?? undefined },
            }),
          ),
        )
        streamingRef.current = null
        setStreaming(null)
        void refreshFromServer()
      }
    })
  }, [dispatch, scope.projectId, scopeTaskId, t])

  // Only follow new messages while the user is near the bottom; once they
  // scroll up to read history, leave the viewport where it is.
  useEffect(() => {
    const element = listRef.current
    if (!element) return
    element.scrollTop = element.scrollHeight
    setAtBottom(true)
  }, [scopeKey])

  useEffect(() => {
    if (!atBottom) return
    const element = listRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [messages.length, atBottom])

  // Stage 3: remember what was already read per thread; show a "new" dot once.
  useEffect(() => {
    if (messages.length === 0 || readMarked.current === scopeKey) return
    readMarked.current = scopeKey
    const key = `todo.chat.read.${scope.kind}.${scopeKey}`
    const lastRead = Number(localStorage.getItem(key) ?? 0)
    setNewIds(
      new Set(
        messages
          .filter((message) => message.sender === 'agent' && Date.parse(message.createdAt) > lastRead)
          .map((message) => message.id),
      ),
    )
    localStorage.setItem(key, String(Date.now()))
  }, [scope.kind, scopeKey, messages])

  useEffect(() => {
    knownCount.current = 0
  }, [scopeKey])

  // A reply that arrives while the dialog is open gets a toast, like any push.
  useEffect(() => {
    if (messages.length > knownCount.current && knownCount.current > 0) {
      const last = messages[messages.length - 1]
      if (last.sender === 'agent' && !last.meta?.errorCode) {
        dispatch(
          uiActions.showToast({
            message: t('chat.newReply', { name: last.agentName || t('chat.agent') }),
          }),
        )
      }
    }
    knownCount.current = messages.length
  }, [dispatch, messages, t])

  // Web: listen for chat changes instead of waiting for the 4s poll.
  useEffect(() => {
    if (isDesktop || typeof EventSource === 'undefined') return
    let source: EventSource | null = null
    try {
      source = new EventSource('/api/chat/events')
      const onChat = (event: Event) => {
        try {
          const data = JSON.parse((event as MessageEvent).data) as {
            taskId?: string | null
            projectId?: string | null
          }
          const sameScope =
            scope.kind === 'task'
              ? !data.taskId || data.taskId === scopeTaskId
              : data.projectId === scope.projectId
          if (sameScope) void refreshFromServer()
        } catch {
          // ignore malformed events
        }
      }
      source.addEventListener('chat', onChat)
      return () => {
        source?.removeEventListener('chat', onChat)
        source?.close()
      }
    } catch {
      return undefined
    }
  }, [scope.kind, scope.projectId, scopeTaskId])

  const pickAgentIds = (text: string): string[] => {
    const mentions = [...text.matchAll(/@([^\s@]+)/g)].map((match) => match[1].toLowerCase())
    if (mentions.length === 0) return []
    const ids = new Set<string>()
    for (const name of mentions) {
      if (name === 'all' || name === 'agents') {
        for (const agent of enabledAgents) ids.add(agent.id)
        continue
      }
      if (name === 'agent') {
        if (enabledAgents[0]) ids.add(enabledAgents[0].id)
        continue
      }
      const hit = enabledAgents.find(
        (agent) => agent.name.toLowerCase() === name || agent.id.toLowerCase() === name,
      )
      if (hit) ids.add(hit.id)
    }
    // An @ we could not resolve still means "ask someone": use the default.
    if (ids.size === 0 && enabledAgents[0]) ids.add(enabledAgents[0].id)
    return [...ids]
  }

  const ask = async (text: string, agentIds: string[]) => {
    setThinking(true)
    try {
      await sendChat({
        taskId: task?.id,
        projectId: scope.projectId ?? undefined,
        text,
        agentIds,
      })
      await refreshFromServer()
    } catch (error) {
      dispatch(
        uiActions.showToast({
          message: t('chat.sendFailed', {
            error: error instanceof Error ? error.message : String(error),
          }),
        }),
      )
    } finally {
      setThinking(false)
    }
  }

  /**
   * Stage 31 (S2) — hand the prompt to the CLI seat.
   *
   * The seat must be attached to the project (the chip next to the title) and
   * the project needs a local folder, because that folder is the CLI's cwd —
   * it decides which AGENTS.md, tools and history the agent sees.
   */
  const askSeat = async (seat: 'pi' | 'opencode', prompt: string) => {
    // Always read fresh: the chips next to the title can be toggled while this
    // thread is open, and a stale `seats: []` would silently refuse to send.
    const info = await seatInfo()
    setSeatState(info)
    const probe = info.seats.find((item) => item.id === seat)
    const attached = project?.id ? info.attached[project.id]?.includes(seat) : false
    console.warn('[seat] ask', {
      seat,
      installed: probe?.installed ?? null,
      attached,
      folder: project?.repo?.target ?? null,
      seats: info.seats.length,
    })
    if (!probe) {
      dispatch(uiActions.showToast({ message: t('chat.seatProbeFailed') }))
      return
    }
    if (!probe.installed) {
      dispatch(uiActions.showToast({ message: t('chat.seatMissing', { name: seat }) }))
      return
    }
    if (!attached) {
      dispatch(uiActions.showToast({ message: t('chat.seatNotAttached', { name: seat }) }))
      return
    }
    if (seatStatus(probe) === 'login') {
      dispatch(uiActions.showToast({ message: t('seat.loginHint', { name: seat }) }))
      return
    }
    if (project?.repo?.kind !== 'local' || !project.repo.target) {
      dispatch(uiActions.showToast({ message: t('chat.seatNoFolder') }))
      return
    }
    const key = threadKeyWithSeat(threadKeyFor({ taskId: scopeTaskId, projectId: scope.projectId }), seat)
    const result = await sendSeatMessage({
      threadKey: key,
      backend: seat,
      cwd: project.repo.target,
      text: prompt,
      projectId: project.id,
    })
    if (!result.ok || !result.runId) {
      dispatch(uiActions.showToast({ message: t('chat.seatFailed', { error: result.error ?? '?' }) }))
      return
    }
    streamingRef.current = { runId: result.runId, seat, threadKey: key, text: '' }
    setStreaming({ runId: result.runId, seat, threadKey: key, text: '', tools: [], permission: null })
  }

  const send = (content: string) => {
    const text = content.trim()
    if (!text) return
    dispatch(
      entitiesActions.chatMessageCreated(
        makeChatMessage({
          taskId: task?.id ?? null,
          projectId: scope.projectId,
          content: text,
        }),
      ),
    )
    setDraft('')

    // Stage 31 (S2) — a leading @pi / @opencode hands the message to a CLI seat.
    const seat = parseSeatMention(text)
    if (seat) {
      void askSeat(seat.seat, seat.prompt)
      return
    }
    const mentioned = seatMentions(text)
    if (mentioned.length > 0) {
      dispatch(
        uiActions.showToast({
          message: t('chat.seatPlacement', { names: mentioned.map((id) => `@${id}`).join(' / ') }),
        }),
      )
      return
    }

    if (/@[^\s@]+/.test(text)) {
      if (enabledAgents.length === 0) {
        dispatch(uiActions.showToast({ message: t('chat.noAgent') }))
        return
      }
      const ids = pickAgentIds(text)
      if (ids.length === 0) return
      void ask(text, ids)
      return
    }
    // Agent chips only decide who answers when the draft has no @mention.
    const ids = selectedAgentIds.filter((id) => enabledAgents.some((agent) => agent.id === id))
    if (ids.length > 0) void ask(text, ids)
  }

  const retry = (message: ChatMessage) => {
    const index = messages.findIndex((item) => item.id === message.id)
    const previous = [...messages.slice(0, index)].reverse().find((item) => item.sender === 'user')
    if (!previous) return
    const ids = message.agentId ? [message.agentId] : enabledAgents.map((agent) => agent.id)
    if (ids.length === 0) return
    void ask(previous.content, ids)
  }

  const actionLabel = (action: ChatAction): string => {
    switch (action.type) {
      case 'complete_task':
        return t('chat.action.complete')
      case 'update_status':
        return t('chat.action.status', { stage: String(action.payload.stage ?? '') })
      case 'add_memo':
        return t('chat.action.memo', { title: String(action.payload.title ?? '') })
      case 'create_subtask':
        return t('chat.action.subtask', { title: String(action.payload.title ?? '') })
      default:
        return ''
    }
  }

  const canApply = (action: ChatAction): boolean =>
    action.type === 'create_subtask' || Boolean(task)

  const applyAction = (message: ChatMessage) => {
    const action = message.action
    if (!action || !canApply(action)) return
    if (action.type === 'complete_task' && task) {
      if (task.status === 'open') dispatch(entitiesActions.taskCompletionToggled(task.id))
    } else if (action.type === 'update_status' && task) {
      const stage = action.payload.stage
      if (stage === 'inbox' || stage === 'todo' || stage === 'doing' || stage === 'done') {
        dispatch(entitiesActions.taskStageChanged({ id: task.id, stage }))
      }
    } else if (action.type === 'add_memo' && task) {
      dispatch(
        entitiesActions.memoCreated(
          makeMemo({
            taskId: task.id,
            title: String(action.payload.title ?? ''),
            body: String(action.payload.body ?? ''),
          }),
        ),
      )
    } else if (action.type === 'create_subtask') {
      dispatch(
        entitiesActions.taskCreated(
          makeTask({
            title: String(action.payload.title ?? '') || task?.title || project?.title || 'New to-do',
            projectId: task?.projectId ?? scope.projectId,
            notes: task ? `来自「${task.title}」` : '来自项目对话',
          }),
        ),
      )
    }
    setApplied((previous) => new Set(previous).add(message.id))
  }

  const dismissAction = (message: ChatMessage) => {
    setDismissed((previous) => new Set(previous).add(message.id))
  }

  const copyPrompt = () => {
    const uri = task ? taskUri(project, task.id) : project ? projectUri(project) : ''
    if (!uri) return
    const prompt = `@agent complete ${uri}`
    void navigator.clipboard?.writeText(prompt).then(() => {
      dispatch(uiActions.showToast({ message: t('chat.promptCopied', { prompt }) }))
    })
  }

  const handleScroll = () => {
    const element = listRef.current
    if (!element) return
    setAtBottom(element.scrollHeight - element.scrollTop - element.clientHeight < 48)
  }

  const jumpToBottom = () => {
    const element = listRef.current
    if (!element) return
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
    setAtBottom(true)
  }

  const toggleAgent = (id: string) => {
    setSelectedAgentIds((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    )
  }

  const tokens = useMemo(() => {
    const characters = messages.reduce((total, message) => total + message.content.length, 0)
    const estimate = Math.round(characters / 4)
    return estimate >= 1000 ? `${(estimate / 1000).toFixed(1)}k` : String(estimate)
  }, [messages])

  const firstNewId = useMemo(() => {
    const first = messages.find((message) => message.sender === 'agent' && newIds.has(message.id))
    return first?.id ?? null
  }, [messages, newIds])

  const suggestions = SUGGESTIONS[scope.kind]

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className={cn('flex min-w-0 items-center gap-2', SECTION_LABEL)}>
          <Bot className="size-3.5 shrink-0" />
          <span className="truncate">{t('chat.title')}</span>
          {messages.length > 0 ? (
            <span className="text-[10.5px] font-medium normal-case tracking-normal text-muted/80">
              {messages.length}
            </span>
          ) : null}
          {newIds.size > 0 ? (
            <span className="shrink-0 rounded-full bg-accent-soft px-1.5 text-[10px] font-medium normal-case tracking-normal text-accent">
              {newIds.size} {t('chat.new')}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            title={t('chat.contextHint')}
            className="text-[10px] tabular-nums text-muted/70"
          >
            {t('chat.context', { n: tokens })}
          </span>
          <button
            type="button"
            onClick={copyPrompt}
            className="flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent-soft"
          >
            <AtSign className="size-3" /> {t('chat.copyPrompt')}
          </button>
        </div>
      </div>

      <div className="relative">
        <div
          ref={listRef}
          onScroll={handleScroll}
          className={cn(
            'overflow-y-auto rounded-lg border border-line bg-panel/50 p-2.5',
            tall ? 'max-h-[min(60vh,560px)]' : 'max-h-64',
          )}
        >
          {messages.length === 0 ? (
            <div className="rounded-md border border-dashed border-line px-4 py-5 text-center">
              <div className="text-[12.5px] font-medium text-soft">{t('chat.empty')}</div>
              <div className="mt-0.5 text-[11px] text-muted">{t('chat.emptyHint')}</div>
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                {suggestions.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDraft(t(key))}
                    className="rounded-full border border-line bg-panel px-2.5 py-1 text-[11px] text-soft transition-colors hover:border-accent/30 hover:bg-accent-soft hover:text-accent"
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((message, index) => {
              const showNewDivider = message.id === firstNewId
              const previous = messages[index - 1]
              const grouped = !showNewDivider && previous?.sender === message.sender
              const agentRole = agents.find((agent) => agent.id === message.agentId)?.role
              return (
                <ChatMessageItem
                  key={message.id}
                  message={message}
                  grouped={grouped}
                  isNew={newIds.has(message.id)}
                  showNewDivider={showNewDivider}
                  agentRole={agentRole}
                  applied={applied.has(message.id)}
                  dismissed={dismissed.has(message.id)}
                  actionLabel={message.action ? actionLabel(message.action) : ''}
                  canApply={message.action ? canApply(message.action) : false}
                  onRetry={() => retry(message)}
                  onApply={() => applyAction(message)}
                  onDismiss={() => dismissAction(message)}
                />
              )
            })
          )}
          {thinking ? (
            <div className="mt-2 flex items-center gap-1.5 px-1 text-[11px] text-muted">
              <Loader2 className="size-3 animate-spin" /> {t('chat.agentThinking')}
            </div>
          ) : null}
        </div>
        {streaming ? (
          <div className="flex items-start gap-2 px-1 py-2">
            <span className="mt-[3px] size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />
            <div className="min-w-0 flex-1">
              <div className="mb-1 text-[10.5px] font-mono text-muted/80">{streaming.seat}</div>
              {streaming.tools.length > 0 ? (
                <div className="mb-1 flex flex-wrap gap-1">
                  {streaming.tools.map((tool, index) => (
                    <span
                      key={`${tool.name}-${index}`}
                      className={cn(
                        'rounded border px-1.5 py-[1px] font-mono text-[10px]',
                        tool.status === 'error'
                          ? 'border-danger/40 text-danger'
                          : tool.status === 'end'
                            ? 'border-line text-muted'
                            : 'border-accent/40 text-accent',
                      )}
                    >
                      {tool.name}
                    </span>
                  ))}
                </div>
              ) : null}
              {streaming.permission ? (
                <div className="mb-2 rounded-lg border border-warning/50 bg-warning/10 px-2.5 py-2">
                  <div className="text-[12px] font-medium">{streaming.permission.title}</div>
                  {streaming.permission.message ? (
                    <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words font-mono text-[10.5px] text-muted">
                      {streaming.permission.message}
                    </pre>
                  ) : null}
                  <div className="mt-2 flex items-center gap-1.5">
                    <Button
                      size="sm"
                      onClick={() => {
                        void respondSeat(streaming.threadKey, streaming.permission!.requestId, true)
                        setStreaming((state) => (state ? { ...state, permission: null } : state))
                      }}
                    >
                      {t('chat.seatAllow')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        void respondSeat(streaming.threadKey, streaming.permission!.requestId, false)
                        setStreaming((state) => (state ? { ...state, permission: null } : state))
                      }}
                    >
                      {t('chat.seatDeny')}
                    </Button>
                  </div>
                </div>
              ) : null}
              <div className="whitespace-pre-wrap break-words text-[13px] leading-[1.55] text-fg/90">
                {streaming.text || t('chat.seatThinking', { name: streaming.seat })}
                <span className="ml-0.5 inline-block h-[13px] w-[6px] animate-pulse bg-accent/70 align-[-2px]" />
              </div>
            </div>
          </div>
        ) : null}
        {!atBottom ? (
          <button
            type="button"
            onClick={jumpToBottom}
            title={t('chat.jumpToBottom')}
            className="absolute bottom-2 right-2 flex size-7 items-center justify-center rounded-full border border-line bg-panel/95 text-muted shadow-lg backdrop-blur transition-colors hover:text-fg"
          >
            <ArrowDown className="size-3.5" />
          </button>
        ) : null}
      </div>

      <ChatComposer
        draft={draft}
        onDraftChange={setDraft}
        onSend={() => send(draft)}
        thinking={thinking}
        agents={enabledAgents}
        selectedAgentIds={selectedAgentIds}
        onToggleAgent={toggleAgent}
        onSelectAuto={() => setSelectedAgentIds([])}
      />
    </div>
  )
}
