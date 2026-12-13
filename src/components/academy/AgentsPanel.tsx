import { useState } from 'react'
import { Bot, Check, Loader2, Play, Plug, TriangleAlert, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import {
  selectAgentModelMap,
  selectAgentRows,
  selectMcpServers,
  type AgentConfigError,
} from '@/store/selectors'
import { call } from '@/lib/bridge'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Empty, RowActions, SectionAdd } from './shared'
import { AgentDialog } from './AgentDialog'
import { DispatchDialog } from './DispatchDialog'

export function AgentsPanel() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const rows = useAppSelector(selectAgentRows)
  const modelMap = useAppSelector(selectAgentModelMap)
  const serverMap = useAppSelector(
    (state) => new Map(selectMcpServers(state).map((server) => [server.id, server])),
  )
  const [editing, setEditing] = useState<string | null>(null)
  const [probe, setProbe] = useState<Record<string, { busy: boolean; text: string; ok: boolean }>>({})
  const [dispatching, setDispatching] = useState<string[] | null>(null)
  const editingAgent = editing && editing !== 'new' ? (rows.find((row) => row.agent.id === editing)?.agent ?? null) : null

  const test = async (row: (typeof rows)[number]) => {
    const agent = row.agent
    if (!row.model || !row.provider) return
    setProbe((prev) => ({ ...prev, [agent.id]: { busy: true, text: '', ok: false } }))
    try {
      const result = await call<{ ok: boolean; ms: number; text: string; error: string; status: number }>(
        'agents:test',
        { provider: row.provider, model: row.model },
      )
      setProbe((prev) => ({
        ...prev,
        [agent.id]: {
          busy: false,
          ok: result.ok,
          text: result.ok ? `${result.ms}ms · ${result.text}` : `${result.status || ''} ${result.error}`.trim(),
        },
      }))
    } catch (error) {
      setProbe((prev) => ({
        ...prev,
        [agent.id]: { busy: false, ok: false, text: error instanceof Error ? error.message : String(error) },
      }))
    }
  }

  return (
    <div className="space-y-1.5">
      <SectionAdd label={t('agents.agents.add')} onClick={() => setEditing('new')} />
      {rows.length === 0 ? <Empty text={t('agents.agents.empty')} /> : null}
      {rows.map((row) => {
        const error: AgentConfigError | null = row.error
        const result = probe[row.agent.id]
        return (
          <div key={row.agent.id} className="rounded-xl border border-line bg-panel/60">
            <div className="group flex items-center gap-2 px-2.5 py-2">
              <Bot className={cn('size-3.5 shrink-0', row.agent.enabled ? 'text-accent' : 'text-muted/60')} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[12.5px] font-medium">{row.agent.name}</span>
                  <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted">
                    {t(`agents.role.${row.agent.role}`)}
                  </span>
                  <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted">
                    {t(`agents.task.${row.agent.taskType}`)}
                  </span>
                  {row.model?.billing === 'paid' ? (
                    <span className="shrink-0 rounded-full border border-[#ff9f0a]/40 px-1.5 text-[10px] leading-[15px] text-[#b26a00] dark:text-[#ffb340]">
                      {t('agents.paid')}
                    </span>
                  ) : null}
                </div>
                <div className="truncate font-mono text-[10.5px] text-muted/80">
                  {row.model ? row.model.id : t('agents.agents.noModel')}
                </div>
              </div>

              {error ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-danger/10 px-1.5 text-[10px] leading-[16px] text-danger">
                  <TriangleAlert className="size-3" />
                  {t(`agents.error.${error}`)}
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#30d158]/12 px-1.5 text-[10px] leading-[16px] text-[#1f9d47] dark:text-[#4ade80]">
                  <Check className="size-3" />
                  {t('agents.agents.ready')}
                </span>
              )}

              <Button
                variant="ghost"
                size="icon-sm"
                title={t('agents.agents.test')}
                disabled={Boolean(error) || result?.busy}
                onClick={() => void test(row)}
                className="text-muted hover:text-fg"
              >
                {result?.busy ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                title={t('agents.dispatch.run')}
                disabled={Boolean(error)}
                onClick={() => setDispatching([row.agent.id])}
                className="text-muted hover:text-fg"
              >
                <Play className="size-3.5" />
              </Button>
              <RowActions
                onEdit={() => setEditing(row.agent.id)}
                onDelete={() => dispatch(entitiesActions.agentDeleted(row.agent.id))}
              />
            </div>

            {row.agent.mcpServerIds.length > 0 || result ? (
              <div className="flex flex-wrap items-center gap-1 border-t border-line/60 px-2.5 py-1.5">
                {row.agent.mcpServerIds.map((id) => (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1 rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted"
                  >
                    <Plug className="size-2.5" />
                    {serverMap.get(id)?.name ?? id}
                  </span>
                ))}
                {result ? (
                  <span
                    className={cn(
                      'ml-auto max-w-full truncate font-mono text-[10.5px]',
                      result.ok ? 'text-[#1f9d47] dark:text-[#4ade80]' : 'text-danger',
                    )}
                    title={result.text}
                  >
                    {result.text}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        )
      })}

      {editing ? (
        <AgentDialog key={editing} agent={editingAgent} modelMap={modelMap} onClose={() => setEditing(null)} />
      ) : null}

      {dispatching ? (
        <DispatchDialog
          preselected={dispatching}
          onClose={() => setDispatching(null)}
          onDone={() => setDispatching(null)}
        />
      ) : null}
    </div>
  )
}
