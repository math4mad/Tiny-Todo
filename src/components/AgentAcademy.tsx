import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Bot,
  Check,
  Copy,
  Cpu,
  KeyRound,
  Loader2,
  Pencil,
  Play,
  Plug,
  Plus,
  Server,
  Trash2,
  TriangleAlert,
  Zap,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { AGENT_TABS, uiActions } from '@/store/uiSlice'
import {
  selectAgentConfigSummary,
  selectAgentRows,
  selectRunRows,
  selectRunningCount,
  selectAgentModelMap,
  selectAgentProviders,
  selectMcpServers,
  selectProviderRows,
  taskTypesForRole,
  type AgentConfigError,
} from '@/store/selectors'
import {
  AGENT_ROLES,
  AGENT_TASK_TYPES,
  type AgentModel,
  type AgentProfile,
  type AgentTaskType,
  type Billing,
  type McpTransport,
} from '@/shared/types'
import { call, isDesktop } from '@/lib/bridge'
import { makeAgentModel, makeAgentProfile, makeAgentProvider, makeMcpServer } from '@/lib/agents'
import type { AgentRun } from '@/shared/types'
import { useT } from '@/i18n'
import { Button } from './ui/button'
import { Input, Textarea } from './ui/input'
import { Dialog, DialogContent } from './ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

/** Which providers have a key on this machine — never the key itself. */
interface KeyStatus {
  id: string
  apiKeyEnv: string
  present: boolean
  matchedEnv: string | null
  source: string | null
}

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

function Stat({
  icon: Icon,
  value,
  label,
  tone,
}: {
  icon: typeof Server
  value: number | string
  label: string
  tone?: 'free' | 'paid'
}) {
  return (
    <span className="inline-flex h-6 items-center gap-1 rounded-full border border-line bg-panel/70 px-2 text-[11px]">
      <Icon
        className={cn(
          'size-3',
          tone === 'free' ? 'text-[#30d158]' : tone === 'paid' ? 'text-[#ff9f0a]' : 'text-muted',
        )}
      />
      <span className="tabular-nums font-medium">{value}</span>
      <span className="text-muted">{label}</span>
    </span>
  )
}

/* ── providers ─────────────────────────────────────────────────────────────── */

function ProvidersPanel({ keyMap, loading }: { keyMap: Map<string, KeyStatus>; loading: boolean }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const rows = useAppSelector(selectProviderRows)
  const [editing, setEditing] = useState<string | null>(null)
  const editingProvider = rows.find((row) => row.provider.id === editing)?.provider ?? null

  return (
    <div className="space-y-1.5">
      <SectionAdd label={t('agents.providers.add')} onClick={() => setEditing('new')} />
      {rows.length === 0 ? <Empty text={t('agents.providers.empty')} /> : null}
      {rows.map(({ provider, models, free, paid }) => {
        const status = keyMap.get(provider.id)
        const present = status?.present ?? false
        return (
          <div
            key={provider.id}
            className="group flex items-center gap-2 rounded-xl border border-line bg-panel/60 px-2.5 py-2"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[12.5px] font-medium">{provider.name}</span>
                {provider.builtin ? (
                  <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted">
                    {t('agents.builtin')}
                  </span>
                ) : null}
                <span className="shrink-0 text-[10.5px] text-muted/70">
                  {t('agents.models.count', { n: models.length })} · {free} {t('agents.free')} · {paid}{' '}
                  {t('agents.paid')}
                </span>
              </div>
              <div className="flex items-center gap-1.5 truncate font-mono text-[10.5px] text-muted/80">
                {provider.baseURL}
              </div>
            </div>

            <span
              title={status?.matchedEnv ?? provider.apiKeyEnv}
              className={cn(
                'inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[10.5px]',
                present
                  ? 'bg-[#30d158]/12 text-[#1f9d47] dark:text-[#4ade80]'
                  : 'bg-danger/10 text-danger',
              )}
            >
              <KeyRound className="size-3" />
              {loading && !status
                ? '…'
                : present
                  ? t('agents.providers.keySet')
                  : t('agents.providers.keyMissing')}
            </span>
            <span className="hidden shrink-0 font-mono text-[10px] text-muted/60 sm:inline">
              {status?.matchedEnv ?? provider.apiKeyEnv}
            </span>

            <RowActions
              onEdit={() => setEditing(provider.id)}
              onDelete={() => dispatch(entitiesActions.providerDeleted(provider.id))}
            />
          </div>
        )
      })}

      {editing ? (
        <ProviderDialog
          key={editing}
          provider={editingProvider}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  )
}

function ProviderDialog({
  provider,
  onClose,
}: {
  provider: ReturnType<typeof selectProviderRows>[number]['provider'] | null
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [name, setName] = useState(provider?.name ?? '')
  const [baseURL, setBaseURL] = useState(provider?.baseURL ?? 'https://api.example.com/v1')
  const [apiKeyEnv, setApiKeyEnv] = useState(provider?.apiKeyEnv ?? '')
  const [apiKeyRequired, setApiKeyRequired] = useState(provider?.apiKeyRequired ?? true)

  const save = () => {
    if (!name.trim()) return
    if (provider) {
      dispatch(
        entitiesActions.providerUpdated({
          id: provider.id,
          patch: {
            name: name.trim(),
            baseURL: baseURL.trim(),
            apiKeyEnv: apiKeyEnv.trim() || undefined,
            apiKeyRequired,
          },
        }),
      )
    } else {
      dispatch(
        entitiesActions.providerCreated(
          makeAgentProvider({
            name: name.trim(),
            baseURL: baseURL.trim(),
            apiKeyEnv: apiKeyEnv.trim(),
            apiKeyRequired,
          }),
        ),
      )
    }
    onClose()
  }

  return (
    <FormDialog
      title={t(provider ? 'agents.providers.edit' : 'agents.providers.add')}
      onClose={onClose}
      onSave={save}
      canSave={Boolean(name.trim())}
    >
      <Field label={t('agents.form.name')}>
        <Input value={name} onChange={(event) => setName(event.target.value)} autoFocus className="h-7" />
      </Field>
      <Field label={t('agents.form.baseUrl')}>
        <Input
          value={baseURL}
          onChange={(event) => setBaseURL(event.target.value)}
          spellCheck={false}
          className="h-7 font-mono text-[12px]"
        />
      </Field>
      <Field label={t('agents.form.keyEnv')} hint={t('agents.form.keyEnvHint')}>
        <Input
          value={apiKeyEnv}
          onChange={(event) => setApiKeyEnv(event.target.value)}
          placeholder={`${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`}
          spellCheck={false}
          className="h-7 font-mono text-[12px]"
        />
      </Field>
      <Toggle
        checked={apiKeyRequired}
        onChange={setApiKeyRequired}
        label={t('agents.form.keyRequired')}
      />
    </FormDialog>
  )
}

/* ── models ────────────────────────────────────────────────────────────────── */

function ModelsPanel() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const rows = useAppSelector(selectProviderRows)
  const modelMap = useAppSelector(selectAgentModelMap)
  const providers = useAppSelector(selectAgentProviders)
  const [billing, setBilling] = useState<Billing | 'all'>('all')
  const [editing, setEditing] = useState<string | null>(null)
  const editingModel = editing && editing !== 'new' ? (modelMap.get(editing) ?? null) : null

  const visible = (models: AgentModel[]) =>
    models.filter((model) => billing === 'all' || model.billing === billing)

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <div className="flex h-7 items-center rounded-md border border-line bg-panel p-0.5">
          {(['all', 'free', 'paid'] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setBilling(option)}
              className={cn(
                'h-6 whitespace-nowrap rounded px-2 text-[11.5px] transition-colors',
                billing === option ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg',
              )}
            >
              {t(`agents.models.${option}`)}
            </button>
          ))}
        </div>
        <div className="ml-auto">
          <SectionAdd label={t('agents.models.add')} onClick={() => setEditing('new')} />
        </div>
      </div>

      {rows.map(({ provider, models }) => {
        const shown = visible(models)
        if (shown.length === 0) return null
        return (
          <section key={provider.id} className="space-y-1">
            <h3 className="px-1 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-muted/80">
              {provider.name}
            </h3>
            {shown.map((model) => (
              <div
                key={model.id}
                className={cn(
                  'group flex items-center gap-2 rounded-xl border border-line bg-panel/60 px-2.5 py-1.5',
                  !model.enabled && 'opacity-60',
                )}
              >
                <span
                  className={cn(
                    'size-[7px] shrink-0 rounded-full',
                    model.billing === 'free' ? 'bg-[#30d158]' : 'bg-[#ff9f0a]',
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px]">{model.label}</div>
                  <div className="truncate font-mono text-[10.5px] text-muted/80">{model.providerModelId}</div>
                </div>
                <span
                  className={cn(
                    'shrink-0 rounded-full border px-1.5 text-[10px] leading-[15px]',
                    model.billing === 'free'
                      ? 'border-[#30d158]/40 text-[#1f9d47] dark:text-[#4ade80]'
                      : 'border-[#ff9f0a]/40 text-[#b26a00] dark:text-[#ffb340]',
                  )}
                >
                  {t(model.billing === 'free' ? 'agents.free' : 'agents.paid')}
                </span>
                <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[10.5px] text-muted">
                  <input
                    type="checkbox"
                    checked={model.enabled}
                    onChange={(event) =>
                      dispatch(
                        entitiesActions.modelUpdated({
                          id: model.id,
                          patch: { enabled: event.target.checked },
                        }),
                      )
                    }
                    className="size-3 accent-[var(--accent)]"
                  />
                  {t('agents.models.enabled')}
                </label>
                <RowActions
                  onEdit={() => setEditing(model.id)}
                  onDelete={() => dispatch(entitiesActions.modelDeleted(model.id))}
                />
              </div>
            ))}
          </section>
        )
      })}

      {editing ? (
        <ModelDialog
          key={editing}
          model={editingModel}
          providers={providers}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  )
}

function ModelDialog({
  model,
  providers,
  onClose,
}: {
  model: AgentModel | null
  providers: ReturnType<typeof selectAgentProviders>
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [providerId, setProviderId] = useState(model?.providerId ?? providers[0]?.id ?? '')
  const [providerModelId, setProviderModelId] = useState(model?.providerModelId ?? '')
  const [label, setLabel] = useState(model?.label ?? '')
  const [billing, setBilling] = useState<Billing>(model?.billing ?? 'free')

  const save = () => {
    if (!providerId || !providerModelId.trim()) return
    if (model) {
      dispatch(
        entitiesActions.modelDeleted(model.id),
      )
      dispatch(
        entitiesActions.modelCreated(
          makeAgentModel({
            providerId,
            providerModelId: providerModelId.trim(),
            label: label.trim(),
            billing,
            enabled: model.enabled,
          }),
        ),
      )
    } else {
      dispatch(
        entitiesActions.modelCreated(
          makeAgentModel({ providerId, providerModelId: providerModelId.trim(), label: label.trim(), billing }),
        ),
      )
    }
    onClose()
  }

  return (
    <FormDialog
      title={t(model ? 'agents.models.edit' : 'agents.models.add')}
      onClose={onClose}
      onSave={save}
      canSave={Boolean(providerId && providerModelId.trim())}
    >
      <Field label={t('agents.form.provider')}>
        <Select value={providerId} onValueChange={setProviderId}>
          <SelectTrigger className="h-7 text-[12px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {providers.map((provider) => (
              <SelectItem key={provider.id} value={provider.id}>
                {provider.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label={t('agents.form.modelId')} hint={t('agents.form.modelIdHint')}>
        <Input
          value={providerModelId}
          onChange={(event) => setProviderModelId(event.target.value)}
          spellCheck={false}
          className="h-7 font-mono text-[12px]"
        />
      </Field>
      <Field label={t('agents.form.label')}>
        <Input value={label} onChange={(event) => setLabel(event.target.value)} className="h-7" />
      </Field>
      <Field label={t('agents.form.billing')} hint={t('agents.form.billingHint')}>
        <div className="flex gap-1">
          {(['free', 'paid'] as Billing[]).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setBilling(option)}
              className={cn(
                'h-7 flex-1 rounded-md border text-[11.5px] transition-colors',
                billing === option
                  ? 'border-accent/50 bg-accent-soft text-accent'
                  : 'border-line text-muted hover:text-fg',
              )}
            >
              {t(`agents.${option}`)}
            </button>
          ))}
        </div>
      </Field>
    </FormDialog>
  )
}

/* ── agents ────────────────────────────────────────────────────────────────── */

function AgentsPanel() {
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

function AgentDialog({
  agent,
  modelMap,
  onClose,
}: {
  agent: AgentProfile | null
  modelMap: Map<string, AgentModel>
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const providers = useAppSelector(selectAgentProviders)
  const servers = useAppSelector(selectMcpServers)
  const [name, setName] = useState(agent?.name ?? '')
  const [role, setRole] = useState<AgentProfile['role']>(agent?.role ?? 'worker')
  const [taskType, setTaskType] = useState<AgentTaskType>(agent?.taskType ?? 'coding')
  const [modelId, setModelId] = useState(agent?.modelId ?? '')
  const [mcpServerIds, setMcpServerIds] = useState<string[]>(agent?.mcpServerIds ?? [])
  const [systemPrompt, setSystemPrompt] = useState(agent?.systemPrompt ?? '')

  const allowedTypes = taskTypesForRole(role)
  const effectiveTaskType = allowedTypes.includes(taskType) ? taskType : allowedTypes[0]

  const save = () => {
    if (!name.trim()) return
    const patch: Partial<AgentProfile> = {
      name: name.trim(),
      role,
      taskType: effectiveTaskType,
      modelId: modelId || null,
      mcpServerIds,
      systemPrompt,
    }
    if (agent) dispatch(entitiesActions.agentUpdated({ id: agent.id, patch }))
    else {
      dispatch(
        entitiesActions.agentCreated(
          makeAgentProfile({ name: name.trim(), role, taskType: effectiveTaskType, modelId: modelId || null, systemPrompt }),
        ),
      )
      const created = name.trim()
      if (created) {
        // mcpServerIds is not part of the factory signature on purpose; set it in the same tick
        const id = created
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
        if (id) dispatch(entitiesActions.agentUpdated({ id, patch: { mcpServerIds } }))
      }
    }
    onClose()
  }

  return (
    <FormDialog
      title={t(agent ? 'agents.agents.edit' : 'agents.agents.add')}
      onClose={onClose}
      onSave={save}
      canSave={Boolean(name.trim())}
    >
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('agents.form.name')}>
          <Input value={name} onChange={(event) => setName(event.target.value)} autoFocus className="h-7" />
        </Field>
        <Field label={t('agents.form.role')}>
          <Select value={role} onValueChange={(value) => setRole(value as AgentProfile['role'])}>
            <SelectTrigger className="h-7 text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AGENT_ROLES.map((option) => (
                <SelectItem key={option} value={option}>
                  {t(`agents.role.${option}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Field label={t('agents.form.taskType')} hint={t('agents.form.taskTypeHint')}>
          <Select value={effectiveTaskType} onValueChange={(value) => setTaskType(value as AgentTaskType)}>
            <SelectTrigger className="h-7 text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(allowedTypes.length ? allowedTypes : AGENT_TASK_TYPES).map((option) => (
                <SelectItem key={option} value={option}>
                  {t(`agents.task.${option}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t('agents.form.model')}>
          <Select value={modelId || 'none'} onValueChange={(value) => setModelId(value === 'none' ? '' : value)}>
            <SelectTrigger className="h-7 text-[12px]">
              <SelectValue placeholder={t('agents.agents.noModel')} />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              <SelectItem value="none">{t('agents.agents.noModel')}</SelectItem>
              {providers.map((provider) => (
                <SelectGroupBlock key={provider.id} label={provider.name}>
                  {[...modelMap.values()]
                    .filter((model) => model.providerId === provider.id)
                    .map((model) => (
                      <SelectItem key={model.id} value={model.id}>
                        {model.label} · {t(model.billing === 'free' ? 'agents.free' : 'agents.paid')}
                      </SelectItem>
                    ))}
                </SelectGroupBlock>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Field label={t('agents.form.mcp')} hint={t('agents.form.mcpHint')}>
        <div className="flex flex-wrap gap-1">
          {servers.map((server) => {
            const on = mcpServerIds.includes(server.id)
            return (
              <button
                key={server.id}
                type="button"
                onClick={() =>
                  setMcpServerIds((prev) =>
                    prev.includes(server.id) ? prev.filter((id) => id !== server.id) : [...prev, server.id],
                  )
                }
                className={cn(
                  'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] transition-colors',
                  on ? 'border-accent/50 bg-accent-soft text-accent' : 'border-line text-muted hover:text-fg',
                )}
              >
                <Plug className="size-2.5" />
                {server.name}
              </button>
            )
          })}
        </div>
      </Field>

      <Field label={t('agents.form.systemPrompt')} hint={t('agents.form.systemPromptHint')}>
        <Textarea
          value={systemPrompt}
          onChange={(event) => setSystemPrompt(event.target.value)}
          rows={4}
          className="text-[12px]"
        />
      </Field>
    </FormDialog>
  )
}

function SelectGroupBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-1 first:mt-0">
      <div className="px-1.5 py-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-muted/70">
        {label}
      </div>
      {children}
    </div>
  )
}

/* ── MCP ───────────────────────────────────────────────────────────────────── */

function McpPanel() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const servers = useAppSelector(selectMcpServers)
  const [editing, setEditing] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const editingServer = editing && editing !== 'new' ? (servers.find((s) => s.id === editing) ?? null) : null

  const configFor = (server: (typeof servers)[number]) => {
    if (server.transport === 'stdio') {
      return JSON.stringify(
        {
          mcpServers: {
            [server.id]: {
              command: server.endpoint,
              ...(server.args.length ? { args: server.args } : {}),
              ...(server.tokenEnv ? { env: { [server.tokenEnv]: '<token>' } } : {}),
            },
          },
        },
        null,
        2,
      )
    }
    return JSON.stringify(
      {
        mcpServers: {
          [server.id]: {
            type: 'http',
            url: server.endpoint,
            ...(server.tokenEnv ? { headers: { Authorization: `Bearer <${server.tokenEnv}>` } } : {}),
          },
        },
      },
      null,
      2,
    )
  }

  const copy = async (server: (typeof servers)[number]) => {
    try {
      await navigator.clipboard.writeText(configFor(server))
      setCopied(server.id)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      dispatch(uiActions.showToast({ message: t('agents.mcp.copyFailed') }))
    }
  }

  return (
    <div className="space-y-1.5">
      <SectionAdd label={t('agents.mcp.add')} onClick={() => setEditing('new')} />
      {servers.length === 0 ? <Empty text={t('agents.mcp.empty')} /> : null}
      {servers.map((server) => (
        <div key={server.id} className="group rounded-xl border border-line bg-panel/60 px-2.5 py-2">
          <div className="flex items-center gap-2">
            <Plug className={cn('size-3.5 shrink-0', server.enabled ? 'text-accent' : 'text-muted/60')} />
            <span className="truncate text-[12.5px] font-medium">{server.name}</span>
            <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] leading-[15px] uppercase text-muted">
              {server.transport}
            </span>
            {server.builtin ? (
              <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted">
                {t('agents.builtin')}
              </span>
            ) : null}
            <div className="ml-auto flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="icon-sm"
                title={t('agents.mcp.copy')}
                onClick={() => void copy(server)}
                className="text-muted hover:text-fg"
              >
                {copied === server.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              </Button>
              <RowActions
                onEdit={() => setEditing(server.id)}
                onDelete={server.builtin ? null : () => dispatch(entitiesActions.mcpServerDeleted(server.id))}
              />
            </div>
          </div>
          <div className="truncate font-mono text-[10.5px] text-muted/80">
            {server.endpoint}
            {server.args.length ? ` ${server.args.join(' ')}` : ''}
          </div>
        </div>
      ))}

      {editing ? (
        <McpDialog key={editing} server={editingServer} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  )
}

function McpDialog({
  server,
  onClose,
}: {
  server: (typeof selectMcpServers extends never ? never : ReturnType<typeof selectMcpServers>[number]) | null
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [name, setName] = useState(server?.name ?? '')
  const [transport, setTransport] = useState<McpTransport>(server?.transport ?? 'http')
  const [endpoint, setEndpoint] = useState(server?.endpoint ?? '')
  const [args, setArgs] = useState(server?.args.join(' ') ?? '')
  const [tokenEnv, setTokenEnv] = useState(server?.tokenEnv ?? '')

  const save = () => {
    if (!name.trim() || !endpoint.trim()) return
    const patch = {
      name: name.trim(),
      transport,
      endpoint: endpoint.trim(),
      args: args.trim() ? args.trim().split(/\s+/) : [],
      tokenEnv: tokenEnv.trim(),
    }
    if (server) dispatch(entitiesActions.mcpServerUpdated({ id: server.id, patch }))
    else dispatch(entitiesActions.mcpServerCreated(makeMcpServer({ ...patch })))
    onClose()
  }

  return (
    <FormDialog
      title={t(server ? 'agents.mcp.edit' : 'agents.mcp.add')}
      onClose={onClose}
      onSave={save}
      canSave={Boolean(name.trim() && endpoint.trim())}
    >
      <Field label={t('agents.form.name')}>
        <Input value={name} onChange={(event) => setName(event.target.value)} autoFocus className="h-7" />
      </Field>
      <Field label={t('agents.form.transport')}>
        <div className="flex gap-1">
          {(['http', 'stdio'] as McpTransport[]).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setTransport(option)}
              className={cn(
                'h-7 flex-1 rounded-md border text-[11.5px] uppercase transition-colors',
                transport === option
                  ? 'border-accent/50 bg-accent-soft text-accent'
                  : 'border-line text-muted hover:text-fg',
              )}
            >
              {option}
            </button>
          ))}
        </div>
      </Field>
      <Field label={transport === 'http' ? t('agents.form.endpoint') : t('agents.form.command')}>
        <Input
          value={endpoint}
          onChange={(event) => setEndpoint(event.target.value)}
          spellCheck={false}
          placeholder={transport === 'http' ? 'http://127.0.0.1:7317/mcp' : 'npx'}
          className="h-7 font-mono text-[12px]"
        />
      </Field>
      {transport === 'stdio' ? (
        <Field label={t('agents.form.args')}>
          <Input
            value={args}
            onChange={(event) => setArgs(event.target.value)}
            spellCheck={false}
            placeholder="-y some-mcp-server"
            className="h-7 font-mono text-[12px]"
          />
        </Field>
      ) : null}
      <Field label={t('agents.form.tokenEnv')} hint={t('agents.form.tokenEnvHint')}>
        <Input
          value={tokenEnv}
          onChange={(event) => setTokenEnv(event.target.value)}
          spellCheck={false}
          className="h-7 font-mono text-[12px]"
        />
      </Field>
    </FormDialog>
  )
}

/* ── shared bits ───────────────────────────────────────────────────────────── */

function SectionAdd({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11.5px] text-muted transition-colors hover:bg-hover hover:text-fg"
    >
      <Plus className="size-3.5" />
      {label}
    </button>
  )
}

function Empty({ text }: { text: string }) {
  return <p className="px-2.5 py-3 text-[11.5px] leading-relaxed text-muted/80">{text}</p>
}

function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: (() => void) | null }) {
  return (
    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
      <Button variant="ghost" size="icon-sm" onClick={onEdit} className="text-muted hover:text-fg">
        <Pencil className="size-3.5" />
      </Button>
      {onDelete ? (
        <Button variant="ghost" size="icon-sm" onClick={onDelete} className="text-muted hover:text-danger">
          <Trash2 className="size-3.5" />
        </Button>
      ) : null}
    </div>
  )
}

function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="block space-y-1">
      <span className="block text-[11px] font-medium text-muted">{label}</span>
      {children}
      {hint ? <span className="block text-[10.5px] leading-relaxed text-muted/70">{hint}</span> : null}
    </label>
  )
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
}) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] text-muted">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-3 accent-[var(--accent)]"
      />
      {label}
    </label>
  )
}

function FormDialog({
  title,
  onClose,
  onSave,
  canSave,
  children,
}: {
  title: string
  onClose: () => void
  onSave: () => void
  canSave: boolean
  children: React.ReactNode
}) {
  const { t } = useT()
  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent title={title} className="w-[min(92vw,520px)]">
        <div className="space-y-2.5 px-5 pb-5 pt-2">
          {children}
          <div className="flex justify-end gap-1 pt-1">
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button size="sm" onClick={onSave} disabled={!canSave}>
              {t('common.save')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/* ── runs (Stage 11) ──────────────────────────────────────────────────────── */

const STATUS_STYLE: Record<AgentRun['status'], string> = {
  running: 'bg-accent-soft text-accent',
  ok: 'bg-[#30d158]/12 text-[#1f9d47] dark:text-[#4ade80]',
  error: 'bg-danger/10 text-danger',
  canceled: 'bg-hover text-muted',
}

function RunsPanel() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const rows = useAppSelector(selectRunRows)
  const running = useAppSelector(selectRunningCount)
  const [open, setOpen] = useState<string | null>(null)
  const [dispatching, setDispatching] = useState<string[] | null>(null)

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <SectionAdd label={t('agents.runs.dispatch')} onClick={() => setDispatching([])} />
        {running > 0 ? (
          <span className="inline-flex h-6 items-center gap-1 rounded-full bg-accent-soft px-2 text-[11px] text-accent">
            <Loader2 className="size-3 animate-spin" />
            {t('agents.runs.running', { n: running })}
          </span>
        ) : null}
        {rows.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              for (const row of rows) dispatch(entitiesActions.runDeleted(row.run.id))
            }}
            className="ml-auto inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted transition-colors hover:bg-hover hover:text-fg"
          >
            <Trash2 className="size-3" />
            {t('agents.runs.clear')}
          </button>
        ) : null}
      </div>

      {rows.length === 0 ? <Empty text={t('agents.runs.empty')} /> : null}

      {rows.map(({ run, taskTitle, projectTitle }) => {
        const expanded = open === run.id
        return (
          <div key={run.id} className="rounded-xl border border-line bg-panel/60">
            <div className="flex items-center gap-2 px-2.5 py-1.5">
              <span
                className={cn(
                  'inline-flex h-[16px] shrink-0 items-center gap-1 rounded-full px-1.5 text-[10px] uppercase',
                  STATUS_STYLE[run.status],
                )}
              >
                {run.status === 'running' ? <Loader2 className="size-2.5 animate-spin" /> : null}
                {run.status}
              </span>
              <span className="truncate text-[12px] font-medium">{run.agentName}</span>
              <span className="shrink-0 text-[10px] text-muted/70">{t(`agents.role.${run.role}`)}</span>
              <span className="min-w-0 truncate font-mono text-[10.5px] text-muted/80">{run.modelId}</span>
              {taskTitle ? (
                <span className="shrink-0 truncate rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted">
                  {taskTitle}
                </span>
              ) : projectTitle ? (
                <span className="shrink-0 truncate rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted">
                  {projectTitle}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : run.id)}
                className="ml-auto shrink-0 tabular-nums text-[10.5px] text-muted/70 hover:text-fg"
              >
                {run.status === 'running' ? '…' : `${run.durationMs}ms`}
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                title={t('agents.runs.delete')}
                onClick={() => dispatch(entitiesActions.runDeleted(run.id))}
                className="text-muted hover:text-danger"
              >
                <Trash2 className="size-3" />
              </Button>
            </div>

            {run.errorCode ? (
              <p className="border-t border-line/60 px-2.5 py-1 text-[10.5px] text-danger">
                {t(`agents.error.${run.errorCode}`)}
                {run.error ? `: ${run.error.slice(0, 240)}` : null}
              </p>
            ) : null}

            {run.output && expanded ? (
              <pre className="max-h-[320px] overflow-auto whitespace-pre-wrap border-t border-line/60 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-fg/90">
                {run.output}
              </pre>
            ) : run.output ? (
              <button
                type="button"
                onClick={() => setOpen(run.id)}
                className="block w-full truncate border-t border-line/60 px-2.5 py-1 text-left text-[11px] text-muted hover:text-fg"
              >
                {run.output.replace(/\s+/g, ' ').slice(0, 160)}
              </button>
            ) : null}
          </div>
        )
      })}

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

/**
 * Dispatch one prompt to a set of agents. The rows appear in the store as soon
 * as the backend starts them (it writes `running` before the calls), so the
 * panel shows progress without any local optimistic state.
 */
function DispatchDialog({
  preselected,
  onClose,
  onDone,
}: {
  preselected: string[]
  onClose: () => void
  onDone: () => void
}) {
  const { t } = useT()
  const rows = useAppSelector(selectAgentRows)
  const ready = rows.filter((row) => !row.error && row.agent.enabled)
  const [picked, setPicked] = useState<string[]>(
    preselected.length > 0 ? preselected : ready.slice(0, 1).map((row) => row.agent.id),
  )
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async () => {
    if (picked.length === 0 || !prompt.trim()) return
    setBusy(true)
    setError('')
    try {
      await call('agents:dispatch', { agentIds: picked, prompt: prompt.trim() })
      onDone()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDialog
      title={t('agents.dispatch.title')}
      onClose={onClose}
      onSave={() => void run()}
      canSave={picked.length > 0 && Boolean(prompt.trim()) && !busy}
    >
      <Field label={t('agents.dispatch.pick')}>
        <div className="flex flex-wrap gap-1">
          {ready.map((row) => {
            const on = picked.includes(row.agent.id)
            return (
              <button
                key={row.agent.id}
                type="button"
                onClick={() =>
                  setPicked((prev) =>
                    prev.includes(row.agent.id) ? prev.filter((id) => id !== row.agent.id) : [...prev, row.agent.id],
                  )
                }
                className={cn(
                  'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] transition-colors',
                  on ? 'border-accent/50 bg-accent-soft text-accent' : 'border-line text-muted hover:text-fg',
                )}
              >
                <Bot className="size-2.5" />
                {row.agent.name}
              </button>
            )
          })}
        </div>
      </Field>

      <Field label={t('agents.dispatch.prompt')} hint={t('agents.dispatch.promptHint')}>
        <Textarea
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          rows={6}
          autoFocus
          className="text-[12px]"
        />
      </Field>

      {error ? <p className="text-[11px] text-danger">{`${t('agents.dispatch.failed')}: ${error}`}</p> : null}
      {busy ? (
        <p className="flex items-center gap-1 text-[11px] text-muted">
          <Loader2 className="size-3 animate-spin" />
          {t('agents.dispatch.running')}
        </p>
      ) : null}
      {picked.length === 0 ? <p className="text-[11px] text-danger">{t('agents.dispatch.none')}</p> : null}
    </FormDialog>
  )
}
