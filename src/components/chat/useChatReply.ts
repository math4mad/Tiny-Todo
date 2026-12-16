import { useState } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import {
  selectChatMessagesForProject,
  selectChatMessagesForTask,
  selectTaskById,
} from '@/store/selectors'
import type {
  AgentProfile,
  ChatAttachment,
  ChatContextRef,
  ChatMessage,
  ChatMessageMeta,
  ChatModelOverride,
  ChatQuoteRef,
} from '@/shared/types'
import { normalizeChatContextRefs } from '@/shared/chatContext'
import { normalizeChatQuotes } from '@/shared/chatQuote'
import { normalizeChatAttachments } from '@/shared/chatAttachments'
import { resolveChatSlashCommand } from '@/shared/chatCommands'
import { makeChatMessage } from '@/lib/tasks'
import { sendChat, stopChat } from '@/lib/bridge'
import { parseSeatMention, seatMentions } from '@/shared/seatChat'
import { refreshFromServer } from '@/lib/sync'
import { useT } from '@/i18n'
import type { ChatScope } from './ChatThread'

export function useChatReply(
  scope: ChatScope,
  options: {
    enabledAgents: AgentProfile[]
    selectedAgentIds: string[]
    setDraft: (value: string) => void
    askSeat: (
      seat: 'pi' | 'opencode',
      prompt: string,
      contextRefs?: ChatContextRef[],
      quotes?: ChatQuoteRef[],
      attachments?: ChatAttachment[],
      steer?: boolean,
    ) => Promise<void>
    /** P1-3 — 本线程的模型 / effort 覆盖；空值表示跟随默认。 */
    override: ChatModelOverride
  },
) {
  const { enabledAgents, selectedAgentIds, setDraft, askSeat, override } = options
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const task = useAppSelector((state) =>
    scope.kind === 'task' ? selectTaskById(state, scope.taskId) : null,
  )
  const messages = useAppSelector((state) =>
    scope.kind === 'task'
      ? selectChatMessagesForTask(state, scope.taskId)
      : selectChatMessagesForProject(state, scope.projectId),
  )
  const [thinking, setThinking] = useState(false)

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

  const ask = async (
    text: string,
    agentIds: string[],
    contextRefs: ChatContextRef[] = [],
    quotes: ChatQuoteRef[] = [],
    attachments: ChatAttachment[] = [],
  ) => {
    setThinking(true)
    try {
      await sendChat({
        taskId: task?.id,
        projectId: scope.projectId ?? undefined,
        text,
        agentIds,
        modelId: override.modelId,
        effort: override.effort,
        ...(contextRefs.length ? { contextRefs } : {}),
        ...(quotes.length ? { quotes } : {}),
        ...(attachments.length ? { attachments } : {}),
      })
      await refreshFromServer()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      // 去重命中不是故障：那一轮还在跑，提示一句就好。
      dispatch(
        uiActions.showToast({
          message: message.includes('ALREADY_RUNNING')
            ? t('chat.alreadyRunning')
            : t('chat.sendFailed', { error: message }),
        }),
      )
    } finally {
      setThinking(false)
    }
  }

  /** P1-3 — 停止当前轮次；没有在跑的轮次时什么也不做。 */
  const stop = async () => {
    const stopped = await stopChat({
      taskId: task?.id ?? null,
      projectId: scope.projectId ?? null,
    }).catch(() => false)
    if (stopped) dispatch(uiActions.showToast({ message: t('chat.stopped') }))
  }

  const send = (
    content: string,
    contextRefs: ChatContextRef[] = [],
    quotes: ChatQuoteRef[] = [],
    attachments: ChatAttachment[] = [],
    steer = false,
    clearDraft = true,
  ): boolean => {
    const expanded = resolveChatSlashCommand(content, lang) ?? content.trim()
    if (!expanded) return false
    const refs = normalizeChatContextRefs(contextRefs) ?? []
    const quoteRefs = normalizeChatQuotes(quotes) ?? []
    const attachmentRefs = normalizeChatAttachments(attachments) ?? []
    const meta: ChatMessageMeta = {}
    if (refs.length) meta.contextRefs = refs
    if (quoteRefs.length) meta.quotes = quoteRefs
    if (attachmentRefs.length) meta.attachments = attachmentRefs
    dispatch(
      entitiesActions.chatMessageCreated(
        makeChatMessage({
          taskId: task?.id ?? null,
          projectId: scope.projectId,
          content: expanded,
          meta: Object.keys(meta).length > 0 ? meta : null,
        }),
      ),
    )
    if (clearDraft) setDraft('')

    // Stage 31 (S2) — a leading @pi / @opencode hands the message to a CLI seat.
    const seat = parseSeatMention(expanded)
    if (seat) {
      void askSeat(seat.seat, seat.prompt, refs, quoteRefs, attachmentRefs, steer)
      return true
    }
    const mentioned = seatMentions(expanded)
    if (mentioned.length > 0) {
      dispatch(
        uiActions.showToast({
          message: t('chat.seatPlacement', { names: mentioned.map((id) => `@${id}`).join(' / ') }),
        }),
      )
      return true
    }

    if (/@[^\s@]+/.test(expanded)) {
      if (enabledAgents.length === 0) {
        dispatch(uiActions.showToast({ message: t('chat.noAgent') }))
        return true
      }
      const ids = pickAgentIds(expanded)
      if (ids.length === 0) return true
      void ask(expanded, ids, refs, quoteRefs, attachmentRefs)
      return true
    }
    // Agent chips only decide who answers when the draft has no @mention.
    const ids = selectedAgentIds.filter((id) => enabledAgents.some((agent) => agent.id === id))
    if (ids.length > 0) void ask(expanded, ids, refs, quoteRefs, attachmentRefs)
    return true
  }

  const retry = (message: ChatMessage) => {
    const index = messages.findIndex((item) => item.id === message.id)
    const previous = [...messages.slice(0, index)].reverse().find((item) => item.sender === 'user')
    if (!previous) return
    const ids = message.agentId ? [message.agentId] : enabledAgents.map((agent) => agent.id)
    if (ids.length === 0) return
    void ask(
      previous.content,
      ids,
      previous.meta?.contextRefs ?? [],
      previous.meta?.quotes ?? [],
      previous.meta?.attachments ?? [],
    )
  }

  return { thinking, send, retry, stop }
}
