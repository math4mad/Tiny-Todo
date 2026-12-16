/** P1 — slash commands and prompt-history recall used by the chat composer. */
import type { Lang } from '@/i18n/translations'

export const CHAT_SLASH_COMMAND_IDS = ['summary', 'next', 'risks'] as const
export type ChatSlashCommandId = (typeof CHAT_SLASH_COMMAND_IDS)[number]

export function matchChatSlashCommands(input: string): ChatSlashCommandId[] {
  const match = /^\/([a-z]*)$/i.exec(input.trim())
  if (!match) return []
  const query = match[1].toLowerCase()
  return CHAT_SLASH_COMMAND_IDS.filter((id) => id.startsWith(query))
}

const PROMPTS: Record<Lang, Record<ChatSlashCommandId, string>> = {
  zh: {
    summary: '请用简洁要点总结当前对话的结论、待办和未决问题。',
    next: '请根据当前上下文给出下一步可执行建议，按优先级排序。',
    risks: '请找出当前上下文里的风险、遗漏和需要确认的假设。',
  },
  en: {
    summary: 'Summarise this conversation: conclusions, open to-dos and unresolved questions, in concise bullets.',
    next: 'Suggest the next actionable steps for this conversation, ordered by priority.',
    risks: 'Identify risks, gaps and assumptions that need confirmation in this context.',
  },
}

export function resolveChatSlashCommand(input: string, lang: Lang): string | null {
  const match = /^\/(summary|next|risks)\s*$/i.exec(input.trim())
  if (!match) return null
  return PROMPTS[lang][match[1].toLowerCase() as ChatSlashCommandId]
}

export function stepPromptHistory(
  history: readonly string[],
  index: number | null,
  direction: 'up' | 'down',
): { index: number | null; value: string | null } {
  if (history.length === 0) return { index: null, value: null }
  if (direction === 'up') {
    const next = index === null ? history.length - 1 : Math.max(0, index - 1)
    return { index: next, value: history[next] ?? null }
  }
  if (index === null) return { index: null, value: null }
  const next = index + 1
  if (next >= history.length) return { index: null, value: '' }
  return { index: next, value: history[next] ?? null }
}
