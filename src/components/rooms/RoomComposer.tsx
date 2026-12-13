import { Globe, Loader2, Plus, Send, Sparkles, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { TranslateFn } from '@/i18n'
import type { AgentProfile, RoomAgentCard } from '@/shared/types'
import { Button } from '../ui/button'
import { MAX_AGENTS } from './useRooms'

export function RoomComposer({
  roomId,
  agents,
  cards,
  selectedAgentIds,
  draft,
  busy,
  posting,
  summoning,
  t,
  onToggleAgent,
  onRemoveAgent,
  onOpenAgentDialog,
  onDraftChange,
  onPost,
  onSummon,
}: {
  roomId: string
  agents: AgentProfile[]
  cards: RoomAgentCard[]
  selectedAgentIds: string[]
  draft: string
  busy: boolean
  posting: boolean
  summoning: boolean
  t: TranslateFn
  onToggleAgent: (agentId: string) => void
  onRemoveAgent: (cardId: string) => void
  onOpenAgentDialog: () => void
  onDraftChange: (value: string) => void
  onPost: () => void
  onSummon: () => void
}) {
  return (
    <div className="shrink-0 border-t border-line px-6 py-3">
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
          {t('rooms.selectAgents')}
        </span>
        {agents.length === 0 && cards.length === 0 ? (
          <span className="text-[10px] text-muted/70">{t('rooms.noAgents')}</span>
        ) : null}
        {agents.map((agent) => {
          const active = selectedAgentIds.includes(agent.id)
          const atLimit = !active && selectedAgentIds.length >= MAX_AGENTS
          return (
            <button
              key={agent.id}
              type="button"
              onClick={() => onToggleAgent(agent.id)}
              disabled={busy || atLimit}
              className={cn(
                'rounded-full border px-2 py-0.5 text-[10.5px] transition-colors disabled:opacity-40',
                active
                  ? 'border-accent/40 bg-accent-soft text-accent'
                  : 'border-line text-soft hover:bg-hover',
              )}
            >
              {agent.name || agent.id}
            </button>
          )
        })}
        {cards.map((card) => {
          const active = selectedAgentIds.includes(card.id)
          const atLimit = !active && selectedAgentIds.length >= MAX_AGENTS
          return (
            <span
              key={card.id}
              className={cn(
                'inline-flex items-center gap-0.5 rounded-full border pl-2 pr-1 py-0.5 text-[10.5px] transition-colors',
                active
                  ? 'border-accent/40 bg-accent-soft text-accent'
                  : 'border-line text-soft',
              )}
            >
              <button
                type="button"
                onClick={() => onToggleAgent(card.id)}
                disabled={busy || atLimit}
                title={
                  [
                    card.url,
                    card.agentId ? `agent: ${card.agentId}` : '',
                    card.description,
                  ]
                    .filter(Boolean)
                    .join(' — ') || undefined
                }
                className="inline-flex min-w-0 items-center gap-1 disabled:opacity-40"
              >
                <Globe className="size-3 shrink-0 opacity-80" />
                <span className="max-w-[160px] truncate">{card.name || card.id}</span>
                <span className="rounded bg-hover px-1 text-[8.5px] font-semibold uppercase tracking-wide text-muted">
                  {t('rooms.surrogate')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void onRemoveAgent(card.id)}
                disabled={busy}
                title={t('rooms.agentRemove')}
                className="rounded-full p-0.5 text-muted transition-colors hover:bg-hover hover:text-danger disabled:opacity-40"
              >
                <X className="size-2.5" />
              </button>
            </span>
          )
        })}
        <button
          type="button"
          onClick={onOpenAgentDialog}
          disabled={!roomId || busy}
          title={t('rooms.agentHint')}
          className="inline-flex items-center gap-1 rounded-full border border-dashed border-line px-2 py-0.5 text-[10.5px] text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
        >
          <Plus className="size-3" />
          {t('rooms.addAgent')}
        </button>
        <span className="ml-auto text-[10px] text-muted/70">
          {t('rooms.maxAgents', { n: MAX_AGENTS })}
        </span>
      </div>

      <div className="rounded-lg border border-line bg-panel px-2.5 py-2 transition-colors focus-within:border-accent/40">
        <textarea
          rows={2}
          value={draft}
          disabled={summoning}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void onPost()
            }
          }}
          placeholder={t('rooms.replyPlaceholder')}
          className="w-full resize-none bg-transparent text-[12.5px] leading-[1.55] text-fg outline-none placeholder:text-muted/70 disabled:opacity-60"
        />
        <div className="mt-1.5 flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[10px] text-muted/70">
            {t('rooms.summonHint')}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={selectedAgentIds.length === 0 || busy}
            onClick={() => void onSummon()}
          >
            {summoning ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            {summoning ? t('rooms.summoning') : t('rooms.summon')}
          </Button>
          <Button
            size="sm"
            disabled={!draft.trim() || busy}
            onClick={() => void onPost()}
            title={t('rooms.send')}
          >
            {posting ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
            {posting ? t('rooms.posting') : t('rooms.post')}
          </Button>
        </div>
      </div>
    </div>
  )
}
