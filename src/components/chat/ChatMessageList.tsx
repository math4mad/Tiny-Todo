import type { RefObject } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { AgentProfile, ChatAction, ChatMessage, ChatQuoteRef } from '@/shared/types'
import { useT, type MessageKey } from '@/i18n'
import { ChatMessageItem } from './ChatMessageItem'
import type { ChatScope } from './ChatThread'

const SUGGESTIONS: Record<ChatScope['kind'], MessageKey[]> = {
  task: ['chat.suggest.summary', 'chat.suggest.subtasks', 'chat.suggest.next'],
  project: ['chat.suggest.projectSummary', 'chat.suggest.projectRisks', 'chat.suggest.projectNext'],
}

export interface ChatMessageListProps {
  kind: ChatScope['kind']
  tall: boolean
  messages: ChatMessage[]
  agents: AgentProfile[]
  newIds: Set<string>
  firstNewId: string | null
  applied: Set<string>
  dismissed: Set<string>
  thinking: boolean
  listRef: RefObject<HTMLDivElement | null>
  onScroll: () => void
  onSuggest: (text: string) => void
  actionLabel: (action: ChatAction) => string
  canApply: (action: ChatAction) => boolean
  onRetry: (message: ChatMessage) => void
  onApply: (message: ChatMessage) => void
  onDismiss: (message: ChatMessage) => void
  onQuote: (quote: ChatQuoteRef) => void
}

export function ChatMessageList({
  kind,
  tall,
  messages,
  agents,
  newIds,
  firstNewId,
  applied,
  dismissed,
  thinking,
  listRef,
  onScroll,
  onSuggest,
  actionLabel,
  canApply,
  onRetry,
  onApply,
  onDismiss,
  onQuote,
}: ChatMessageListProps) {
  const { t } = useT()
  const suggestions = SUGGESTIONS[kind]

  return (
    <div
      ref={listRef}
      onScroll={onScroll}
      className={cn(
        'overflow-y-auto rounded-lg border border-line bg-panel/50 p-2.5',
        tall ? 'max-h-[min(60vh,560px)]' : 'max-h-64',
      )}
    >
      {messages.length === 0 ? (
        <div className="rounded-md border border-dashed border-line px-4 py-5 text-center">
          <div className="text-[12.5px] font-medium text-soft">{t('chat.empty')}</div>
          <div className="mt-0.5 text-[11px] text-muted">{t('chat.emptyHint')}</div>
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {suggestions.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => onSuggest(t(key))}
                className="rounded-full border border-line bg-panel px-2.5 py-1 text-[11px] text-soft transition-colors hover:border-accent/30 hover:bg-accent-soft hover:text-accent"
              >
                {t(key)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        messages.map((message, index) => {
          const showNewDivider = message.id === firstNewId
          const previous = messages[index - 1]
          const grouped = !showNewDivider && previous?.sender === message.sender
          const agentRole = agents.find((agent) => agent.id === message.agentId)?.role
          return (
            <ChatMessageItem
              key={message.id}
              message={message}
              grouped={grouped}
              isNew={newIds.has(message.id)}
              showNewDivider={showNewDivider}
              agentRole={agentRole}
              applied={applied.has(message.id)}
              dismissed={dismissed.has(message.id)}
              actionLabel={message.action ? actionLabel(message.action) : ''}
              canApply={message.action ? canApply(message.action) : false}
              onRetry={() => onRetry(message)}
              onApply={() => onApply(message)}
              onDismiss={() => onDismiss(message)}
              onQuote={onQuote}
            />
          )
        })
      )}
      {thinking ? (
        <div className="mt-2 flex items-center gap-1.5 px-1 text-[11px] text-muted">
          <Loader2 className="size-3 animate-spin" /> {t('chat.agentThinking')}
        </div>
      ) : null}
    </div>
  )
}
