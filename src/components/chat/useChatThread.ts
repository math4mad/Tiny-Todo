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
import {
  chatContextRefKey,
  mergeChatContextRefs,
} from '@/shared/chatContext'
import { chatQuoteKey, normalizeChatQuotes } from '@/shared/chatQuote'
import { normalizeChatAttachments } from '@/shared/chatAttachments'
import type { QueuedChatItem } from '@/shared/chatQueue'
import { parseSeatMention } from '@/shared/seatChat'
import type {
  ChatAttachment,
  ChatContextRef,
  ChatModelOverride,
  ChatQuoteRef,
} from '@/shared/types'
import { isDesktop } from '@/lib/bridge'
import { refreshFromServer } from '@/lib/sync'
import { useT } from '@/i18n'
import { useChatStash } from '@/hooks/useChatStash'
import type { ChatScope } from './ChatThread'
import { useChatMessageActions } from './useChatMessageActions'
import { useChatReadState } from './useChatReadState'
import { useChatReply } from './useChatReply'
import { useChatQueue } from './useChatQueue'
import { useChatScroll } from './useChatScroll'
import { useSeatStream } from './useSeatStream'

export type ChatSendMode = 'queue' | 'steer'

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

  const [quoteState, setQuoteState] = useState<{ key: string; items: ChatQuoteRef[] }>(() => ({
    key: threadKey,
    items: [],
  }))
  const quotes = quoteState.key === threadKey ? quoteState.items : []
  const updateQuotes = (updater: (current: ChatQuoteRef[]) => ChatQuoteRef[]) => {
    setQuoteState((state) => ({
      key: threadKey,
      items: updater(state.key === threadKey ? state.items : []),
    }))
  }

  const [attachmentState, setAttachmentState] = useState<{
    key: string
    items: ChatAttachment[]
  }>(() => ({ key: threadKey, items: [] }))
  const attachments = attachmentState.key === threadKey ? attachmentState.items : []
  const updateAttachments = (updater: (current: ChatAttachment[]) => ChatAttachment[]) => {
    setAttachmentState((state) => ({
      key: threadKey,
      items: updater(state.key === threadKey ? state.items : []),
    }))
  }

  const [sendMode, setSendMode] = useState<ChatSendMode>('queue')
  const stash = useChatStash(threadKey)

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
  const busy = reply.thinking || Boolean(seat.streaming)
  const { queued, enqueue, removeQueued } = useChatQueue({
    threadKey,
    busy,
    replySend: reply.send,
  })

  const clearPending = () => {
    updateContextRefs(() => [])
    updateQuotes(() => [])
    updateAttachments(() => [])
  }

  const addContextRefs = (refs: ChatContextRef[]) => {
    updateContextRefs((current) => mergeChatContextRefs(current, refs))
  }
  const removeContextRef = (ref: ChatContextRef) => {
    updateContextRefs((current) =>
      current.filter((item) => chatContextRefKey(item) !== chatContextRefKey(ref)),
    )
  }

  const addQuote = (quote: ChatQuoteRef) => {
    updateQuotes((current) => normalizeChatQuotes([...current, quote]) ?? current)
  }
  const removeQuote = (quote: ChatQuoteRef) => {
    updateQuotes((current) =>
      current.filter((item) => chatQuoteKey(item) !== chatQuoteKey(quote)),
    )
  }
  const updateQuoteComment = (quote: ChatQuoteRef, comment: string) => {
    updateQuotes((current) =>
      current.map((item) =>
        chatQuoteKey(item) === chatQuoteKey(quote)
          ? { ...item, ...(comment.trim() ? { comment: comment.trim() } : { comment: undefined }) }
          : item,
      ),
    )
  }

  const addAttachments = (items: ChatAttachment[]) => {
    updateAttachments((current) => normalizeChatAttachments([...current, ...items]) ?? current)
  }
  const removeAttachment = (attachment: ChatAttachment) => {
    updateAttachments((current) => current.filter((item) => item.id !== attachment.id))
  }

  const send = (content: string): boolean => {
    const hasPreamble = contextRefs.length > 0 || quotes.length > 0 || attachments.length > 0
    const text = content.trim() || (hasPreamble ? t('chat.emptyPromptFallback') : '')
    if (!text) return false
    const seatMention = parseSeatMention(text)
    const canSteer =
      busy && sendMode === 'steer' && seat.streaming?.seat === 'pi' && seatMention?.seat === 'pi'
    if (busy && !canSteer) {
      enqueue({ text, contextRefs, quotes, attachments })
      setDraft('')
      clearPending()
      return true
    }
    const sent = reply.send(text, contextRefs, quotes, attachments, canSteer)
    if (sent) clearPending()
    return sent
  }

  const editQueued = (item: QueuedChatItem) => {
    removeQueued(item.id)
    setDraft(item.text)
    if (item.contextRefs?.length) addContextRefs(item.contextRefs)
    if (item.quotes?.length) updateQuotes((current) => normalizeChatQuotes([...current, ...item.quotes!]) ?? current)
    if (item.attachments?.length) addAttachments(item.attachments)
  }

  const appendDraft = (text: string) => {
    const next = text.trim()
    if (!next) return
    setDraft((current) => (current.trim() ? `${current}\n\n${next}` : next))
    dispatch(uiActions.showToast({ message: t('chat.addedToChat') }))
  }

  const stashOrRestore = () => {
    const hasContent = Boolean(
      draft.trim() || contextRefs.length || quotes.length || attachments.length,
    )
    if (hasContent) {
      stash.add({
        text: draft,
        contextRefs,
        quotes,
        attachments,
        at: Date.now(),
      })
      setDraft('')
      clearPending()
      dispatch(uiActions.showToast({ message: t('chat.stashed') }))
      return
    }
    const restored = stash.popLatest()
    if (!restored) {
      dispatch(uiActions.showToast({ message: t('chat.stashEmpty') }))
      return
    }
    if (restored.text) setDraft((current) => (current ? `${current}\n${restored.text}` : restored.text))
    if (restored.contextRefs?.length) {
      updateContextRefs((current) => mergeChatContextRefs(current, restored.contextRefs))
    }
    if (restored.quotes?.length) {
      updateQuotes((current) => normalizeChatQuotes([...current, ...restored.quotes!]) ?? current)
    }
    if (restored.attachments?.length) addAttachments(restored.attachments)
    dispatch(uiActions.showToast({ message: t('chat.stashRestored') }))
  }

  const history = useMemo(
    () => messages.filter((message) => message.sender === 'user').map((message) => message.content),
    [messages],
  )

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
    appendDraft,
    contextRefs,
    addContextRefs,
    removeContextRef,
    quotes,
    addQuote,
    removeQuote,
    updateQuoteComment,
    attachments,
    addAttachments,
    removeAttachment,
    queued,
    removeQueued,
    editQueued,
    sendMode,
    setSendMode,
    stashCount: stash.count,
    stashOrRestore,
    history,
    thinking: busy,
    agentThinking: reply.thinking,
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
    respondPermission: seat.respondPermission,
    /** P1-2 — 仅 pi 坐席的流式轮次支持插入（Steer），其余走排队。 */
    canSteer: Boolean(busy && seat.streaming?.seat === 'pi'),
    /** P1-3 — 本线程的模型 / effort 覆盖与停止当前轮次。 */
    models: models.filter((model) => model.enabled),
    override,
    setOverride,
    stop: reply.stop,
  }
}
