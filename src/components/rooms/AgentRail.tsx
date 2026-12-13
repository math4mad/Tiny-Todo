import { cn } from '@/lib/utils'
import type { TranslateFn } from '@/i18n'
import type { ChatRoomAgentInfo, RoomTopic } from '@/shared/types'

export function AgentRail({
  running,
  liveAgents,
  topic,
  agentBusyId,
  t,
  onSummonAgent,
}: {
  running: boolean
  liveAgents: ChatRoomAgentInfo[]
  topic: RoomTopic | null
  agentBusyId: string
  t: TranslateFn
  onSummonAgent: (agent: ChatRoomAgentInfo) => void
}) {
  return (
    <aside className="flex w-[218px] shrink-0 flex-col border-l border-line">
      <div className="shrink-0 border-b border-line px-3 py-2.5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
          <span>{t('rooms.agentRail')}</span>
          <span className="tabular-nums text-muted/70">{liveAgents.length}</span>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {!running ? (
          <p className="px-1 py-4 text-[11px] leading-relaxed text-muted">
            {t('rooms.agentRailOffline')}
          </p>
        ) : liveAgents.length === 0 ? (
          <p className="px-1 py-4 text-[11px] text-muted">{t('rooms.agentRailEmpty')}</p>
        ) : (
          <div className="space-y-1">
            {liveAgents.map((agent) => (
              <div
                key={agent.id}
                className={cn(
                  'rounded-lg border border-line/70 px-2 py-1.5',
                  !agent.enabled && 'opacity-50',
                )}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      agent.enabled ? 'bg-success' : 'bg-muted/40',
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
                    {agent.name}
                  </span>
                  <span
                    className={cn(
                      'rounded px-1 text-[9px] font-semibold uppercase tracking-wide',
                      agent.billing === 'paid'
                        ? 'bg-danger/10 text-danger'
                        : 'bg-hover text-muted',
                    )}
                  >
                    {agent.billing}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[10px] text-muted" title={agent.model}>
                  {agent.provider}
                  {agent.model ? ` · ${agent.model}` : ''}
                </div>
                <button
                  type="button"
                  disabled={!topic || !agent.enabled || Boolean(agentBusyId)}
                  onClick={() => void onSummonAgent(agent)}
                  title={agent.description || undefined}
                  className="mt-1 w-full rounded border border-line px-1.5 py-0.5 text-[10.5px] text-soft transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
                >
                  {agentBusyId === agent.id ? t('rooms.summoningShort') : t('rooms.summonAgent')}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  )
}
