/** P1 — per-thread prompt stash persisted in localStorage (device-local). */
import { useState } from 'react'
import {
  loadChatStash,
  pushChatStash,
  saveChatStash,
  type ChatStashItem,
} from '@/shared/chatStash'

export function useChatStash(threadKey: string) {
  const [state, setState] = useState<{ key: string; items: ChatStashItem[] }>(() => ({
    key: threadKey,
    items: loadChatStash(threadKey),
  }))
  const items = state.key === threadKey ? state.items : []

  const mutate = (updater: (current: ChatStashItem[]) => ChatStashItem[]): void => {
    setState((previous) => {
      const base = previous.key === threadKey ? previous.items : loadChatStash(threadKey)
      const next = updater(base)
      saveChatStash(threadKey, next)
      return { key: threadKey, items: next }
    })
  }

  const add = (item: ChatStashItem): void => {
    mutate((current) => pushChatStash(current, item))
  }

  const popLatest = (): ChatStashItem | null => {
    const base = state.key === threadKey ? state.items : loadChatStash(threadKey)
    const item = base[base.length - 1] ?? null
    if (!item) return null
    mutate((current) => current.slice(0, -1))
    return item
  }

  return { items, count: items.length, add, popLatest }
}
