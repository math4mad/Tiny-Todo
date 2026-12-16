/** P1 — prompt stash (draft + context refs + quotes + attachments) per chat thread. */
import type { ChatAttachment, ChatContextRef, ChatQuoteRef } from './types'
import { normalizeChatContextRefs } from './chatContext'
import { normalizeChatQuotes } from './chatQuote'
import { normalizeChatAttachments } from './chatAttachments'

export const CHAT_STASH_LIMIT = 20

export interface ChatStashItem {
  text: string
  contextRefs?: ChatContextRef[]
  quotes?: ChatQuoteRef[]
  attachments?: ChatAttachment[]
  at: number
}

export function normalizeChatStashItem(raw: unknown): ChatStashItem | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const text = typeof value.text === 'string' ? value.text.slice(0, 40_000) : ''
  const contextRefs = normalizeChatContextRefs(value.contextRefs)
  const quotes = normalizeChatQuotes(value.quotes)
  const attachments = normalizeChatAttachments(value.attachments)
  const at = typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : 0
  if (!text.trim() && !contextRefs && !quotes && !attachments) return null
  return {
    text,
    ...(contextRefs ? { contextRefs } : {}),
    ...(quotes ? { quotes } : {}),
    ...(attachments ? { attachments } : {}),
    at,
  }
}

export function normalizeChatStash(raw: unknown): ChatStashItem[] {
  if (!Array.isArray(raw)) return []
  const out: ChatStashItem[] = []
  for (const item of raw.slice(-CHAT_STASH_LIMIT)) {
    const normalized = normalizeChatStashItem(item)
    if (normalized) out.push(normalized)
  }
  return out
}

export function pushChatStash(items: ChatStashItem[], item: ChatStashItem): ChatStashItem[] {
  const normalized = normalizeChatStashItem(item)
  if (!normalized) return items
  return [...items, normalized].slice(-CHAT_STASH_LIMIT)
}

export function chatStashStorageKey(threadKey: string): string {
  return `todo.chat.stash.${threadKey}`
}

export function loadChatStash(threadKey: string): ChatStashItem[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(chatStashStorageKey(threadKey))
    return raw ? normalizeChatStash(JSON.parse(raw)) : []
  } catch {
    return []
  }
}

export function saveChatStash(threadKey: string, items: ChatStashItem[]): void {
  if (typeof localStorage === 'undefined') return
  try {
    if (items.length === 0) localStorage.removeItem(chatStashStorageKey(threadKey))
    else localStorage.setItem(chatStashStorageKey(threadKey), JSON.stringify(items))
  } catch {
    // storage full / disabled: stash is a convenience, not required for chat
  }
}
