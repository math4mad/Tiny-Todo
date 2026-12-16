import { ArrowDown, AtSign, Bot } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useT } from '@/i18n'
import { ChatComposer } from './ChatComposer'
import { ChatMessageList } from './ChatMessageList'
import { StreamingReply } from './StreamingReply'
import { useChatThread } from './useChatThread'

/**
 * The to-do's conversation with an agent. Messages are persisted in the shared
 * library (so every device sees one thread); an @mention asks the built-in
 * agents to reply through `/api/chat/send`, and an agent may attach an action
 * the user can apply in one click.
 */
export type ChatScope =
  | { kind: 'task'; taskId: string; projectId: string | null }
  | { kind: 'project'; projectId: string }

export function ChatThread({ scope, tall = false }: { scope: ChatScope; tall?: boolean }) {
  const { t } = useT()
  const thread = useChatThread(scope)

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className={cn('flex min-w-0 items-center gap-2', SECTION_LABEL)}>
          <Bot className="size-3.5 shrink-0" />
          <span className="truncate">{t('chat.title')}</span>
          {thread.messages.length > 0 ? (
            <span className="text-[10.5px] font-medium normal-case tracking-normal text-muted/80">
              {thread.messages.length}
            </span>
          ) : null}
          {thread.newIds.size > 0 ? (
            <span className="shrink-0 rounded-full bg-accent-soft px-1.5 text-[10px] font-medium normal-case tracking-normal text-accent">
              {thread.newIds.size} {t('chat.new')}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            title={t('chat.contextHint')}
            className="text-[10px] tabular-nums text-muted/70"
          >
            {t('chat.context', { n: thread.tokens })}
          </span>
          <button
            type="button"
            onClick={thread.copyPrompt}
            className="flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent-soft"
          >
            <AtSign className="size-3" /> {t('chat.copyPrompt')}
          </button>
        </div>
      </div>

      <div className="relative">
        <ChatMessageList
          kind={scope.kind}
          tall={tall}
          messages={thread.messages}
          agents={thread.agents}
          newIds={thread.newIds}
          firstNewId={thread.firstNewId}
          applied={thread.applied}
          dismissed={thread.dismissed}
          thinking={thread.thinking}
          listRef={thread.listRef}
          onScroll={thread.handleScroll}
          onSuggest={thread.setDraft}
          actionLabel={thread.actionLabel}
          canApply={thread.canApply}
          onRetry={thread.retry}
          onApply={thread.applyAction}
          onDismiss={thread.dismissAction}
        />
        {thread.streaming ? (
          <StreamingReply streaming={thread.streaming} setStreaming={thread.setStreaming} />
        ) : null}
        {!thread.atBottom ? (
          <button
            type="button"
            onClick={thread.jumpToBottom}
            title={t('chat.jumpToBottom')}
            className="absolute bottom-2 right-2 flex size-7 items-center justify-center rounded-full border border-line bg-panel/95 text-muted shadow-lg backdrop-blur transition-colors hover:text-fg"
          >
            <ArrowDown className="size-3.5" />
          </button>
        ) : null}
      </div>

      <ChatComposer
        draft={thread.draft}
        onDraftChange={thread.setDraft}
        onSend={() => thread.send(thread.draft)}
        thinking={thread.thinking}
        agents={thread.agents}
        selectedAgentIds={thread.selectedAgentIds}
        onToggleAgent={thread.toggleAgent}
        onSelectAuto={() => thread.setSelectedAgentIds([])}
        models={thread.models}
        override={thread.override}
        onOverrideChange={thread.setOverride}
        onStop={() => void thread.stop()}
        contextRefs={thread.contextRefs}
        onAddContexts={thread.addContextRefs}
        onRemoveContext={thread.removeContextRef}
      />
    </div>
  )
}
