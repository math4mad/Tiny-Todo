/** P1 — queued chat messages waiting for the current turn to finish. */
import type { ChatAttachment, ChatContextRef, ChatQuoteRef } from './types'

export interface QueuedChatItem {
  id: string
  text: string
  contextRefs?: ChatContextRef[]
  quotes?: ChatQuoteRef[]
  attachments?: ChatAttachment[]
}

export function makeQueuedChatItem(
  input: Omit<QueuedChatItem, 'id'> & { id?: string },
): QueuedChatItem {
  return {
    id: input.id ?? `queued_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    text: input.text,
    ...(input.contextRefs?.length ? { contextRefs: input.contextRefs } : {}),
    ...(input.quotes?.length ? { quotes: input.quotes } : {}),
    ...(input.attachments?.length ? { attachments: input.attachments } : {}),
  }
}
