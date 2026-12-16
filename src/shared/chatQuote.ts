/** P1 — quote / cite selected assistant text into a chat message. */
import type { ChatQuoteRef } from './types'

export const MAX_CHAT_QUOTES = 4
export const MAX_CHAT_QUOTE_TEXT = 2000
export const MAX_CHAT_QUOTE_COMMENT = 300
export const MAX_CHAT_QUOTE_PROMPT_CHARS = 4000

export function chatQuoteKey(quote: Pick<ChatQuoteRef, 'messageId' | 'text'>): string {
  return `${quote.messageId}:${quote.text}`
}

export function normalizeChatQuote(raw: unknown): ChatQuoteRef | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const messageId = typeof value.messageId === 'string' ? value.messageId.trim().slice(0, 200) : ''
  const text =
    typeof value.text === 'string'
      ? value.text
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map((line) => line.replace(/[ \t]+/g, ' ').trim())
          .filter(Boolean)
          .join('\n')
          .slice(0, MAX_CHAT_QUOTE_TEXT)
      : ''
  if (!messageId || !text) return null
  const quote: ChatQuoteRef = { messageId, text }
  if (typeof value.comment === 'string' && value.comment.trim()) {
    quote.comment = value.comment.trim().slice(0, MAX_CHAT_QUOTE_COMMENT)
  }
  return quote
}

export function normalizeChatQuotes(raw: unknown): ChatQuoteRef[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: ChatQuoteRef[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (out.length >= MAX_CHAT_QUOTES) break
    const quote = normalizeChatQuote(item)
    if (!quote) continue
    const key = chatQuoteKey(quote)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(quote)
  }
  return out.length > 0 ? out : undefined
}

export function buildChatQuotePromptBlock(quotes: readonly ChatQuoteRef[] | undefined): string {
  const normalized = normalizeChatQuotes(quotes)
  if (!normalized?.length) return ''
  const blocks = normalized.map((quote) => {
    const lines = [`- “${quote.text}”`, `  - 来源消息：${quote.messageId}`]
    if (quote.comment) lines.push(`  - 批注：${quote.comment}`)
    return lines.join('\n')
  })
  const text = blocks.join('\n')
  return text.length > MAX_CHAT_QUOTE_PROMPT_CHARS
    ? `${text.slice(0, MAX_CHAT_QUOTE_PROMPT_CHARS)}…`
    : text
}
