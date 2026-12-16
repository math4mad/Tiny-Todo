import { useRef, useState, type FormEvent } from 'react'
import { ArrowUp, Loader2, Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { sendChat } from '@/lib/bridge'
import { makeChatMessage } from '@/lib/tasks'
import type { AgentProfile, ChatMessage, ChatModelOverride } from '@/shared/types'
import { useT } from '@/i18n'
import type { ChatScope } from './ChatThread'

/**
 * P1 — temporary side chat beside the main thread. Messages live only in this
 * panel and requests run with `ephemeral: true` so the shared library keeps
 * the main thread clean; answers can be inserted into the main draft.
 */
export function ChatSidePane({
  scope,
  agents,
  override,
  onAddToChat,
  onClose,
}: {
  scope: ChatScope
  agents: AgentProfile[]
  override: ChatModelOverride
  onAddToChat: (text: string) => void
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [agentId, setAgentId] = useState(agents[0]?.id ?? '')
  const listRef = useRef<HTMLDivElement>(null)
  const selectedAgent = agents.find((agent) => agent.id === agentId) ?? agents[0]
  const taskId = scope.kind === 'task' ? scope.taskId : undefined

  const send = async (event?: FormEvent) => {
    event?.preventDefault()
    const text = draft.trim()
    if (!text || busy) return
    const userMessage = makeChatMessage({
      taskId: taskId ?? null,
      projectId: scope.projectId ?? null,
      content: text,
    })
    setMessages((current) => [...current, userMessage])
    setDraft('')
    if (!selectedAgent) {
      dispatch(uiActions.showToast({ message: t('chat.noAgent') }))
      return
    }
    setBusy(true)
    try {
      const result = await sendChat({
        taskId,
        projectId: scope.projectId ?? undefined,
        text,
        agentIds: [selectedAgent.id],
        modelId: override.modelId,
        effort: override.effort,
        ephemeral: true,
      })
      setMessages((current) => [...current, ...result.replies])
      requestAnimationFrame(() => {
        const element = listRef.current
        if (element) element.scrollTop = element.scrollHeight
      })
    } catch (error) {
      dispatch(
        uiActions.showToast({
          message: t('chat.sendFailed', {
            error: error instanceof Error ? error.message : String(error),
          }),
        }),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      data-chat-side-pane
      className="mb-2 rounded-lg border border-accent/20 bg-panel/70 p-2"
    >
      <div className="mb-1.5 flex items-center gap-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-accent">
          {t('chat.sideTitle')}
        </span>
        <span className="truncate text-[10px] text-muted">{t('chat.sideHint')}</span>
        {agents.length > 1 ? (
          <select
            value={selectedAgent?.id ?? ''}
            onChange={(event) => setAgentId(event.target.value)}
            className="ml-auto h-6 max-w-[120px] rounded border border-line bg-panel px-1 text-[10.5px] text-soft outline-none"
          >
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          title={t('chat.sideClose')}
          aria-label={t('chat.sideClose')}
          className="ml-auto rounded p-0.5 text-muted hover:bg-hover hover:text-fg"
        >
          <X className="size-3" />
        </button>
      </div>
      {messages.length > 0 ? (
        <div ref={listRef} className="mb-1.5 max-h-44 space-y-1.5 overflow-y-auto rounded bg-hover/25 p-1.5">
          {messages.map((message) => (
            <div
              key={message.id}
              className={cn('flex flex-col', message.sender === 'user' ? 'items-end' : 'items-start')}
            >
              <div
                className={cn(
                  'max-w-[90%] whitespace-pre-wrap break-words rounded-md px-2 py-1 text-[11.5px] leading-[1.5]',
                  message.sender === 'user'
                    ? 'bg-accent text-accent-fg'
                    : 'border border-line bg-panel text-fg',
                )}
              >
                {message.content}
              </div>
              {message.sender === 'agent' ? (
                <button
                  type="button"
                  onClick={() => onAddToChat(message.content)}
                  className="mt-0.5 flex items-center gap-0.5 rounded px-1 text-[10px] text-accent hover:bg-accent-soft"
                >
                  <Plus className="size-2.5" /> {t('chat.sideAdd')}
                </button>
              ) : null}
            </div>
          ))}
          {busy ? (
            <div className="flex items-center gap-1 text-[10.5px] text-muted">
              <Loader2 className="size-3 animate-spin" /> {t('chat.agentThinking')}
            </div>
          ) : null}
        </div>
      ) : null}
      <form onSubmit={(event) => void send(event)} className="flex items-center gap-1.5">
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t('chat.sidePlaceholder')}
          className="h-7 min-w-0 flex-1 rounded-md border border-line bg-panel px-2 text-[11.5px] outline-none focus:border-accent/40"
        />
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          title={t('chat.send')}
          className="grid size-7 place-items-center rounded-md bg-accent text-accent-fg disabled:opacity-45"
        >
          {busy ? <Loader2 className="size-3 animate-spin" /> : <ArrowUp className="size-3.5" />}
        </button>
      </form>
    </section>
  )
}
