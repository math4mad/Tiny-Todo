/** P1 — normalize persisted tool / permission timeline items on chat replies. */
import type { ChatTimelineItem } from './types'

export const MAX_CHAT_TIMELINE_ITEMS = 40

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function normalizeChatTimeline(raw: unknown): ChatTimelineItem[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: ChatTimelineItem[] = []
  for (const item of raw) {
    if (out.length >= MAX_CHAT_TIMELINE_ITEMS) break
    if (!item || typeof item !== 'object') continue
    const value = item as Record<string, unknown>
    if (value.kind === 'tool') {
      const name = str(value.name, 80)
      const status = value.status
      if (!name || (status !== 'start' && status !== 'end' && status !== 'error')) continue
      out.push({
        kind: 'tool',
        name,
        status,
        summary: str(value.summary, 200),
      })
    } else if (value.kind === 'permission') {
      const title = str(value.title, 200)
      if (!title) continue
      const permission: ChatTimelineItem = {
        kind: 'permission',
        title,
        message: str(value.message, 1000),
      }
      const requestId = str(value.requestId, 120)
      if (requestId) permission.requestId = requestId
      if (value.decision === 'allow' || value.decision === 'deny') {
        permission.decision = value.decision
      }
      out.push(permission)
    }
  }
  return out.length > 0 ? out : undefined
}
