import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Bot, Cpu, Plug, Server, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { AGENT_TABS, uiActions } from '@/store/uiSlice'
import { selectAgentConfigSummary, selectAgentProviders } from '@/store/selectors'
import { call, isDesktop } from '@/lib/bridge'
import { useT } from '@/i18n'
import { Stat, type KeyStatus } from './academy/shared'
import { ProvidersPanel } from './academy/ProvidersPanel'
import { ModelsPanel } from './academy/ModelsPanel'
import { AgentsPanel } from './academy/AgentsPanel'
import { McpPanel } from './academy/McpPanel'
import { RunsPanel } from './academy/RunsPanel'

/**
 * Agent Academy (Stage 10) — the configuration half of Agent-Academy.
 *
 * Four sections: the providers (OpenAI-compatible endpoints, key by env name),
 * the models they offer (free / paid), the agent roster (role + task type +
 * model + MCP servers) and the global MCP servers themselves. Nothing here
 * stores a secret: keys are read from `.env` by the backend and reported as
 * present / missing.
 */
export function AgentAcademy() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const tab = useAppSelector((state) => state.ui.agentsTab)
  const summary = useAppSelector(selectAgentConfigSummary)
  const policy = useAppSelector((state) => state.entities.billingPolicy)
  const providers = useAppSelector(selectAgentProviders)
  const [keys, setKeys] = useState<KeyStatus[]>([])
  const [loadingKeys, setLoadingKeys] = useState(false)

  // Which providers actually have a key is probed once per provider list; the
  // probe lives inside the effect so it never writes state during the render
  // pass that scheduled it.
  useEffect(() => {
    if (!isDesktop || providers.length === 0) return
    let live = true
    void (async () => {
      setLoadingKeys(true)
      try {
        const next = await call<KeyStatus[]>('agents:env', { providers })
        if (live) setKeys(next)
      } catch {
        if (live) setKeys([])
      } finally {
        if (live) setLoadingKeys(false)
      }
    })()
    return () => {
      live = false
    }
  }, [providers])

  const keyMap = useMemo(() => new Map(keys.map((status) => [status.id, status])), [keys])

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[860px] space-y-3 px-5 pb-24 pt-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Stat icon={Server} value={summary.providers} label={t('agents.stat.providers')} />
          <Stat icon={Cpu} value={summary.models} label={t('agents.stat.models')} />
          <Stat icon={Zap} value={summary.free} label={t('agents.stat.free')} tone="free" />
          <Stat icon={Zap} value={summary.paid} label={t('agents.stat.paid')} tone="paid" />
          <Stat icon={Bot} value={`${summary.ready}/${summary.agents}`} label={t('agents.stat.ready')} />
          <Stat icon={Plug} value={summary.mcpServers} label={t('agents.stat.mcp')} />
          <button
            type="button"
            onClick={() =>
              dispatch(entitiesActions.billingPolicySet(policy === 'strict' ? 'any' : 'strict'))
            }
            title={t('agents.policy.hint')}
            className={cn(
              'ml-auto inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] transition-colors',
              policy === 'strict'
                ? 'border-[#ff9f0a]/40 bg-[#ff9f0a]/10 text-[#b26a00] dark:text-[#ffb340]'
                : 'border-line text-muted hover:text-fg',
            )}
          >
            <Zap className="size-3" />
            {t(policy === 'strict' ? 'agents.policy.strict' : 'agents.policy.any')}
          </button>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-hover p-0.5">
          {AGENT_TABS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => dispatch(uiActions.setAgentsTab(option))}
              className={cn(
                'h-7 flex-1 whitespace-nowrap rounded-[7px] px-2 text-[11.5px] font-medium transition-all',
                tab === option ? 'bg-panel text-fg shadow-sm' : 'text-muted hover:text-fg',
              )}
            >
              {t(`agents.tab.${option}`)}
            </button>
          ))}
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
          >
            {tab === 'providers' ? <ProvidersPanel keyMap={keyMap} loading={loadingKeys} /> : null}
            {tab === 'models' ? <ModelsPanel /> : null}
            {tab === 'agents' ? <AgentsPanel /> : null}
            {tab === 'mcp' ? <McpPanel /> : null}
            {tab === 'runs' ? <RunsPanel /> : null}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}
