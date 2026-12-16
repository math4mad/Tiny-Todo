import { useEffect, useRef, useState } from 'react'
import { makeQueuedChatItem, type QueuedChatItem } from '@/shared/chatQueue'
import type { ChatAttachment, ChatContextRef, ChatQuoteRef } from '@/shared/types'

type QueueItemInput = {
  text: string
  contextRefs?: ChatContextRef[]
  quotes?: ChatQuoteRef[]
  attachments?: ChatAttachment[]
}

type ReplySend = (
  text: string,
  contextRefs?: ChatContextRef[],
  quotes?: ChatQuoteRef[],
  attachments?: ChatAttachment[],
  steer?: boolean,
  clearDraft?: boolean,
) => boolean

/**
 * P1 — per-thread outbox used while a turn is running. The oldest queued item
 * is sent automatically once the current reply settles; the next one waits for
 * its own turn.
 */
export function useChatQueue({
  threadKey,
  busy,
  replySend,
}: {
  threadKey: string
  busy: boolean
  replySend: ReplySend
}) {
  const [queueState, setQueueState] = useState<{ key: string; items: QueuedChatItem[] }>(() => ({
    key: threadKey,
    items: [],
  }))
  const queued = queueState.key === threadKey ? queueState.items : []
  const updateQueue = (updater: (current: QueuedChatItem[]) => QueuedChatItem[]) => {
    setQueueState((state) => ({
      key: threadKey,
      items: updater(state.key === threadKey ? state.items : []),
    }))
  }

  const sendRef = useRef(replySend)
  useEffect(() => {
    sendRef.current = replySend
  })
  // 一个自动发送后要等 busy 真的出现再回落，避免排队的第二条一起冲出去。
  const awaitingBusyRef = useRef(false)
  const [queueTick, setQueueTick] = useState(0)
  useEffect(() => {
    if (busy) awaitingBusyRef.current = false
  }, [busy])
  const nextQueued = queued[0]
  useEffect(() => {
    if (busy || awaitingBusyRef.current || !nextQueued) return
    const timer = window.setTimeout(() => {
      updateQueue((current) => current.filter((item) => item.id !== nextQueued.id))
      awaitingBusyRef.current = true
      // 坐席校验失败时不会变 busy：给一个兜底，别让队列卡死。
      window.setTimeout(() => {
        if (!awaitingBusyRef.current) return
        awaitingBusyRef.current = false
        setQueueTick((tick) => tick + 1)
      }, 2000)
      sendRef.current(
        nextQueued.text,
        nextQueued.contextRefs,
        nextQueued.quotes,
        nextQueued.attachments,
        false,
        false,
      )
    }, 40)
    return () => window.clearTimeout(timer)
    // nextQueued identity is stable per id; updateQueue is render-local.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, nextQueued?.id, threadKey, queueTick])

  const enqueue = (item: QueueItemInput) => {
    updateQueue((current) => [...current, makeQueuedChatItem(item)])
  }
  const removeQueued = (id: string) => {
    updateQueue((current) => current.filter((item) => item.id !== id))
  }
  return { queued, enqueue, removeQueued }
}
