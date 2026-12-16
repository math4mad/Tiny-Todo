/** P1 — text/file attachments on chat messages (text first, no heavy binaries). */
import type { ChatAttachment } from './types'

export const MAX_CHAT_ATTACHMENTS = 5
export const MAX_ATTACHMENT_TEXT_CHARS = 32_000
export const CHAT_LARGE_PASTE_THRESHOLD = 32_768
export const MAX_ATTACHMENT_FILE_BYTES = 512 * 1024
export const MAX_ATTACHMENTS_PROMPT_CHARS = 12_000

function makeId(): string {
  return `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function normalizeChatAttachment(raw: unknown): ChatAttachment | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const id = typeof value.id === 'string' ? value.id.trim().slice(0, 120) : ''
  const name = typeof value.name === 'string' ? value.name.trim().slice(0, 200) : ''
  if (!id || !name) return null
  const kind = value.kind === 'text' ? 'text' : 'file'
  const size =
    typeof value.size === 'number' && Number.isFinite(value.size) && value.size >= 0
      ? Math.round(value.size)
      : 0
  const attachment: ChatAttachment = { id, name, kind, size }
  if (kind === 'text' && typeof value.content === 'string') {
    attachment.content = value.content.slice(0, MAX_ATTACHMENT_TEXT_CHARS)
  }
  return attachment
}

export function normalizeChatAttachments(raw: unknown): ChatAttachment[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: ChatAttachment[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (out.length >= MAX_CHAT_ATTACHMENTS) break
    const attachment = normalizeChatAttachment(item)
    if (!attachment || seen.has(attachment.id)) continue
    seen.add(attachment.id)
    out.push(attachment)
  }
  return out.length > 0 ? out : undefined
}

export function makeTextAttachment(name: string, content: string): ChatAttachment {
  return {
    id: makeId(),
    name: name.trim().slice(0, 200) || 'pasted-text.txt',
    kind: 'text',
    size: content.length,
    content: content.slice(0, MAX_ATTACHMENT_TEXT_CHARS),
  }
}

export function makeFileAttachment(file: { name: string; size: number }): ChatAttachment {
  return {
    id: makeId(),
    name: file.name.trim().slice(0, 200) || 'file',
    kind: 'file',
    size: Math.max(0, Math.round(file.size)),
  }
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

export function buildChatAttachmentsPromptBlock(
  attachments: readonly ChatAttachment[] | undefined,
): string {
  const normalized = normalizeChatAttachments(attachments)
  if (!normalized?.length) return ''
  const blocks = normalized.map((attachment) => {
    const head = `### 附件：${attachment.name}（${attachment.kind === 'text' ? '文本' : '文件'}，${formatAttachmentSize(attachment.size)}）`
    if (attachment.kind !== 'text' || !attachment.content) return head
    return `${head}\n${attachment.content.slice(0, 8000)}`
  })
  const text = blocks.join('\n\n')
  return text.length > MAX_ATTACHMENTS_PROMPT_CHARS
    ? `${text.slice(0, MAX_ATTACHMENTS_PROMPT_CHARS)}…`
    : text
}
