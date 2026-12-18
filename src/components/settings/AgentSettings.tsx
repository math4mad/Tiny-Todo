import { useEffect, useState } from 'react'
import { Copy, Plug, RotateCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'
import { call, isDesktop, on } from '@/lib/bridge'
import { seatInfo, setSeats } from '@/lib/seats'
import { useAppSelector } from '@/store/hooks'
import { selectProjects } from '@/store/selectors'
import { projectPolicyFor } from '@/shared/projectPolicy'
import {
  SEAT_POLICIES,
  seatStatus,
  type SeatId,
  type SeatPolicy,
  type SeatState,
} from '@/shared/seats'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import type { HealthMcpTools } from '@/shared/health'
import { CopyButton, SettingsSection } from './shared'
import { McpToolsPanel } from './mcp/McpToolsPanel'

export interface McpStatus {
  enabled: boolean
  running: boolean
  port: number
  url: string | null
  sseUrl: string | null
  token: string
  calls: number
  lastCallAt: string | null
  error: string | null
  tools: HealthMcpTools
  config: { mcpServers: Record<string, unknown> } | null
}

/**
 * Stage 31 — the pi CLI seat: what the probe found, its model and its policy.
 * Only the pi agent is configurable; other providers are configured inside pi.
 */
function PiSeatSettings() {
  const { t } = useT()
  const [state, setState] = useState<SeatState | null>(null)

  useEffect(() => {
    if (!isDesktop) return
    let live = true
    void seatInfo(true).then((next) => {
      if (live) setState(next)
    })
    return () => {
      live = false
    }
  }, [])

  if (!isDesktop) return null

  const savePolicy = async (id: SeatId, policy: SeatPolicy) => {
    if (!state) return
    setState({ ...state, policies: { ...state.policies, [id]: policy } })
    await setSeats({ policies: { [id]: policy } })
  }

  const saveModel = async (id: SeatId, value: string) => {
    if (!state) return
    setState({ ...state, models: { ...state.models, [id]: value } })
    await setSeats({ models: { [id]: value } })
  }

  return (
    <SettingsSection titleKey="settings.seats" hintKey="settings.seatsHint" scope="host">
      {state?.seats
        .filter((seat) => seat.id === 'pi')
        .map((seat) => {
          const status = seatStatus(seat)
          return (
            <div key={seat.id} className="rounded-xl border border-line bg-hover/40 p-3">
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    status === 'ready'
                      ? 'bg-success'
                      : status === 'running'
                        ? 'bg-accent'
                        : status === 'login'
                          ? 'bg-warning'
                          : 'bg-muted/40',
                  )}
                />
                <span className="font-mono text-ui font-medium">{seat.label}</span>
                {seat.version ? (
                  <span className="text-caption text-muted">{seat.version}</span>
                ) : (
                  <span className="text-caption text-muted">{t('seat.missing')}</span>
                )}
                {status === 'login' ? (
                  <span className="text-caption text-warning">{t('seat.login')}</span>
                ) : null}
              </div>
              {seat.installed ? (
                <div className="mt-1.5 space-y-1.5">
                  <div>
                    <div className="mb-1 text-caption uppercase tracking-wide text-muted">
                      {t('settings.seatPolicy')}
                    </div>
                    <div className="flex gap-1">
                      {SEAT_POLICIES.map((policy) => {
                        const selected = (state.policies[seat.id] ?? 'confirm') === policy
                        return (
                          <button
                            key={policy}
                            type="button"
                            onClick={() => void savePolicy(seat.id, policy)}
                            aria-pressed={selected}
                            className={cn(
                              'h-7 rounded-md border px-2 text-meta transition-colors',
                              selected
                                ? 'border-accent/40 bg-accent-soft font-medium text-accent'
                                : 'border-line text-soft hover:bg-hover',
                            )}
                          >
                            {t(`seat.policy.${policy}`)}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                  <Input
                    value={state.models[seat.id] ?? ''}
                    placeholder={t('settings.seatModelPlaceholder')}
                    onChange={(event) => void saveModel(seat.id, event.target.value)}
                    className="h-7 font-mono text-caption"
                  />
                </div>
              ) : (
                <p className="mt-1 text-caption text-muted">
                  {t('seat.missingHint', { name: seat.label })}
                </p>
              )}
            </div>
          )
        })}
    </SettingsSection>
  )
}

/**
 * Stage 56 — 项目策略的只读视图。修改入口在项目标题栏（SeatBar），
 * 这里只确认「改了一次对整个项目生效」的结果，避免两处可写造成分叉。
 */
function ProjectPolicySettings() {
  const { t } = useT()
  const [state, setState] = useState<SeatState | null>(null)
  const projects = useAppSelector(selectProjects)

  useEffect(() => {
    if (!isDesktop) return
    let live = true
    void seatInfo().then((next) => {
      if (live) setState(next)
    })
    return () => {
      live = false
    }
  }, [])

  if (!isDesktop || !state) return null

  return (
    <SettingsSection
      titleKey="settings.projectPolicy"
      hintKey="settings.projectPolicyHint"
      scope="host"
    >
      {projects.length === 0 ? (
        <p className="text-caption leading-relaxed text-muted">{t('settings.projectPolicyEmpty')}</p>
      ) : (
        <div className="space-y-1">
          {projects.map((project) => {
            const policy = projectPolicyFor(state.projectPolicy, project.id)
            const overridden = Boolean(state.projectPolicy[project.id])
            return (
              <div
                key={project.id}
                className="flex items-center gap-2 rounded-lg border border-line bg-hover/40 px-2 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-meta">{project.title}</span>
                {!overridden ? (
                  <span className="text-caption uppercase tracking-wide text-muted">
                    {t('settings.projectPolicyDefault')}
                  </span>
                ) : null}
                <span className="rounded-full bg-accent-soft px-1.5 py-[1px] text-caption text-accent">
                  {t(`seat.policy.${policy.approval}`)}
                </span>
                <span className="rounded-full bg-hover px-1.5 py-[1px] text-caption text-muted">
                  {t(`projectPolicy.verification.${policy.verification}`)}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </SettingsSection>
  )
}

function McpSettings() {
  const { locale, t, tn } = useT()
  const [status, setStatus] = useState<McpStatus | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!isDesktop) return
    void call<McpStatus>('mcpStatus').then(setStatus, () => setStatus(null))
    return on('mcp:status', (data) => setStatus(data as McpStatus))
  }, [])

  if (!isDesktop) return null

  const toggle = async () => {
    if (!status) return
    setBusy(true)
    try {
      setStatus(await call<McpStatus>('mcpSetEnabled', { enabled: !status.enabled }))
    } finally {
      setBusy(false)
    }
  }

  const rotate = async () => {
    setBusy(true)
    try {
      setStatus(await call<McpStatus>('mcpRotateToken', {}))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsSection titleKey="settings.mcp" hintKey="settings.mcpDesc" scope="host">
      <div className="rounded-xl border border-line bg-hover/40 p-3">
        <div className="flex items-center gap-2">
          <div
            className={cn(
              'flex size-7 items-center justify-center rounded-lg',
              status?.running ? 'bg-[#30d158]/12 text-[#30d158]' : 'bg-hover text-muted',
            )}
          >
            <Plug className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-ui font-medium">
              {status?.running ? t('settings.mcpRunning') : t('settings.mcpStopped')}
              {status?.running ? (
                <span className="size-1.5 rounded-full bg-[#30d158]" aria-hidden />
              ) : null}
            </div>
            <div className="truncate text-caption text-muted">
              {status?.error
                ? status.error
                : status?.url
                  ? status.url
                  : t('settings.mcpUnavailable')}
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void toggle()} disabled={busy}>
            {status?.enabled ? t('settings.mcpDisable') : t('settings.mcpEnable')}
          </Button>
        </div>

        {status?.running && status.url ? (
          <div className="mt-2.5 space-y-1.5">
            <div className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1">
              <span className="text-caption uppercase tracking-wide text-muted">
                {t('settings.mcpEndpoint')}
              </span>
              <code className="min-w-0 flex-1 truncate text-caption">{status.url}</code>
              <CopyButton value={status.url} label={t('settings.mcpCopy')} />
            </div>
            <div className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1">
              <span className="text-caption uppercase tracking-wide text-muted">
                {t('settings.mcpToken')}
              </span>
              <code className="min-w-0 flex-1 truncate text-caption text-muted">
                {'•'.repeat(12)}
                {status.token.slice(-4)}
              </code>
              <CopyButton value={status.token} label={t('settings.mcpCopy')} />
              <button
                type="button"
                title={t('settings.mcpRotate')}
                onClick={() => void rotate()}
                disabled={busy}
                className="rounded p-1 text-muted transition-colors hover:bg-hover hover:text-fg"
              >
                <RotateCw className="size-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (status.config) {
                    void navigator.clipboard.writeText(JSON.stringify(status.config, null, 2))
                  }
                }}
              >
                <Copy className="size-3.5" />
                {t('settings.mcpCopyConfig')}
              </Button>
              <span className="ml-auto text-caption text-muted">
                {status.lastCallAt ? tn('settings.mcpCalls', status.calls) : t('settings.mcpIdle')}
              </span>
            </div>
            <div className="space-y-0.5">
              <p className="text-caption text-muted">
                {t('settings.mcpToolsCount', {
                  enabled: status.tools.enabled,
                  total: status.tools.total,
                })}
              </p>
              <p className="text-caption leading-relaxed text-muted">
                {t('settings.mcpHint')}
                {status.lastCallAt
                  ? ` · ${new Date(status.lastCallAt).toLocaleTimeString(locale, {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}`
                  : ''}
              </p>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-caption leading-relaxed text-muted">
            {t('settings.mcpDesc')}
          </p>
        )}
      </div>
    </SettingsSection>
  )
}

export function AgentSettings() {
  return (
    <div className="space-y-5">
      <PiSeatSettings />
      <ProjectPolicySettings />
      <McpSettings />
      <McpToolsPanel />
    </div>
  )
}
