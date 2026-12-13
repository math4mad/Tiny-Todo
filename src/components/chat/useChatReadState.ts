import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppDispatch } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import type { ChatMessage } from '@/shared/types'
import { useT } from '@/i18n'
import type { ChatScope } from './ChatThread'

export function useChatReadState(scope: ChatScope, scopeKey: string, messages: ChatMessage[]) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [newIds, setNewIds] = useState<Set<string>>(new Set())
  const knownCount = useRef(0)
  const readMarked = useRef('')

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

  const firstNewId = useMemo(() => {
    const first = messages.find((message) => message.sender === 'agent' && newIds.has(message.id))
    return first?.id ?? null
  }, [messages, newIds])

  return { newIds, firstNewId }
}
