import { useEffect, useMemo, useState } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import {
  selectAgentModels,
  selectAgents,
  selectChatMessagesForProject,
  selectChatMessagesForTask,
  selectProjectById,
  selectTaskById,
} from '@/store/selectors'
import { projectUri, taskUri } from '@/shared/uri'
import { chatThreadKey, normalizeChatModelOverride } from '@/shared/chatModel'
import { chatContextRefKey, mergeChatContextRefs } from '@/shared/chatContext'
import type { ChatContextRef, ChatModelOverride } from '@/shared/types'
import { isDesktop } from '@/lib/bridge'
import { refreshFromServer } from '@/lib/sync'
import { useT } from '@/i18n'
import type { ChatScope } from './ChatThread'
import { useChatMessageActions } from './useChatMessageActions'
import { useChatReadState } from './useChatReadState'
import { useChatReply } from './useChatReply'
import { useChatScroll } from './useChatScroll'
import { useSeatStream } from './useSeatStream'

export function useChatThread(scope: ChatScope) {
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
  const models = useAppSelector(selectAgentModels)
  const [draft, setDraft] = useState('')
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([])
  const prelude = useAppSelector((state) => state.ui.chatPrelude)
  const threadKey = chatThreadKey({ taskId: scopeTaskId, projectId: scope.projectId })
  const [contextState, setContextState] = useState<{ key: string; refs: ChatContextRef[] }>(() => ({
    key: threadKey,
    refs: [],
  }))
  const contextRefs = contextState.key === threadKey ? contextState.refs : []
  const updateContextRefs = (updater: (current: ChatContextRef[]) => ChatContextRef[]) => {
    setContextState((state) => ({
      key: threadKey,
      refs: updater(state.key === threadKey ? state.refs : []),
    }))
  }

  // P1-3 — 覆盖按线程存：换任务就换一份，恢复默认就是删掉这个键。
  const overrideKey = threadKey
  const storedOverride = useAppSelector((state) => state.ui.chatModelOverrides[overrideKey])
  const override = useMemo(() => normalizeChatModelOverride(storedOverride), [storedOverride])
  const setOverride = (next: ChatModelOverride) => {
    dispatch(uiActions.setChatModelOverride({ key: overrideKey, override: next }))
  }

  // Stage 32 / P0 — a card hands a draft and/or context chips here once.
  useEffect(() => {
    if (!prelude || prelude.key !== threadKey) return
    // Consumed after the render that delivered it, not during that pass.
    void (async () => {
      if (prelude.text) setDraft(prelude.text)
      if (prelude.contextRefs?.length) {
        updateContextRefs((current) => mergeChatContextRefs(current, prelude.contextRefs))
      }
      dispatch(uiActions.chatPreludeTaken())
    })()
    // updateContextRefs is a render-local helper; the prelude/key drive this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prelude, threadKey, dispatch])

  const seat = useSeatStream(scope)
  const scroll = useChatScroll(scopeKey, messages.length)
  const read = useChatReadState(scope, scopeKey, messages)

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

  const reply = useChatReply(scope, {
    enabledAgents,
    selectedAgentIds,
    setDraft,
    askSeat: seat.askSeat,
    override,
  })
  const actions = useChatMessageActions(scope)

  const addContextRefs = (refs: ChatContextRef[]) => {
    updateContextRefs((current) => mergeChatContextRefs(current, refs))
  }
  const removeContextRef = (ref: ChatContextRef) => {
    updateContextRefs((current) =>
      current.filter((item) => chatContextRefKey(item) !== chatContextRefKey(ref)),
    )
  }
  const send = (content: string): boolean => {
    const sent = reply.send(content, contextRefs)
    if (sent) updateContextRefs(() => [])
    return sent
  }

  const tokens = useMemo(() => {
    const characters = messages.reduce((total, message) => total + message.content.length, 0)
    const estimate = Math.round(characters / 4)
    return estimate >= 1000 ? `${(estimate / 1000).toFixed(1)}k` : String(estimate)
  }, [messages])

  const copyPrompt = () => {
    const uri = task ? taskUri(project, task.id) : project ? projectUri(project) : ''
    if (!uri) return
    const prompt = `@agent complete ${uri}`
    void navigator.clipboard?.writeText(prompt).then(() => {
      dispatch(uiActions.showToast({ message: t('chat.promptCopied', { prompt }) }))
    })
  }

  const toggleAgent = (id: string) => {
    setSelectedAgentIds((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    )
  }

  return {
    messages,
    agents: enabledAgents,
    draft,
    setDraft,
    contextRefs,
    addContextRefs,
    removeContextRef,
    thinking: reply.thinking,
    send,
    retry: reply.retry,
    applied: actions.applied,
    dismissed: actions.dismissed,
    actionLabel: actions.actionLabel,
    canApply: actions.canApply,
    applyAction: actions.applyAction,
    dismissAction: actions.dismissAction,
    newIds: read.newIds,
    firstNewId: read.firstNewId,
    selectedAgentIds,
    setSelectedAgentIds,
    toggleAgent,
    copyPrompt,
    tokens,
    listRef: scroll.listRef,
    atBottom: scroll.atBottom,
    handleScroll: scroll.handleScroll,
    jumpToBottom: scroll.jumpToBottom,
    streaming: seat.streaming,
    setStreaming: seat.setStreaming,
    /** P1-3 — 本线程的模型 / effort 覆盖与停止当前轮次。 */
    models: models.filter((model) => model.enabled),
    override,
    setOverride,
    stop: reply.stop,
  }
}
