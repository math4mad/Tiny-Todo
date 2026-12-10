import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  Copy,
  FolderOpen,
  HardDrive,
  Laptop,
  Moon,
  Plus,
  Plug,
  RefreshCw,
  RotateCw,
  Sun,
  ExternalLink,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions, type LanguageMode, type PaletteId, type ThemeMode } from '@/store/uiSlice'
import { PALETTES } from '@/store/uiSlice'
import { PALETTE_PREVIEW } from '@/lib/palettes'
import { selectCounts, selectTags, selectProjects, selectTasks } from '@/store/selectors'
import { syncNow } from '@/lib/sync'
import { peerInfo, runPeerSync, setPeer, type PeerSettings, type PeerSyncMode } from '@/lib/peerSync'
import { seatInfo, setSeats } from '@/lib/seats'
import { SEAT_POLICIES, seatStatus, type SeatId, type SeatPolicy, type SeatState } from '@/shared/seats'
import {
  addRootFromPicker,
  adoptAllProjects,
  projectRoots,
  scanAndAdopt,
  setProjectRoots,
  writeProjectFile,
  type ScanSummary,
} from '@/lib/projectScan'
import { isDesktop, call, on, openExternal } from '@/lib/bridge'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Dialog, DialogContent } from './ui/dialog'
import { PriorityFlag } from './bits'
import { useT } from '@/i18n'

/** Stage 13 — the payload of the backend's `db:info`. */
interface DbInfo {
  path: string
  schema: number
  rows: Record<string, number>
  sizeBytes: number
  journalMode: string
}

function PalettePicker({ value, onChange }: { value: PaletteId; onChange: (value: PaletteId) => void }) {
  const { t } = useT()
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {PALETTES.map((id) => {
        const preview = PALETTE_PREVIEW[id]
        const active = value === id
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            className={cn(
              'group flex items-center gap-2 rounded-lg border p-1.5 text-left transition-colors',
              active ? 'border-accent/60 bg-accent-soft' : 'border-line hover:bg-hover',
            )}
          >
            <span className="flex h-7 w-9 shrink-0 overflow-hidden rounded-[5px] border border-line">
              <span
                className="flex-1"
                style={{ background: preview.light.bg }}
                aria-hidden
              >
                <span
                  className="m-auto mt-1.5 block size-1.5 rounded-full"
                  style={{ background: preview.light.accent }}
                />
              </span>
              <span
                className="flex-1"
                style={{ background: preview.dark.bg }}
                aria-hidden
              >
                <span
                  className="m-auto mt-1.5 block size-1.5 rounded-full"
                  style={{ background: preview.dark.accent }}
                />
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-medium">{t(preview.labelKey)}</span>
            </span>
            {active ? <Check className="size-3.5 shrink-0 text-accent" /> : null}
          </button>
        )
      })}
    </div>
  )
}

function Segment({ value, onChange }: { value: ThemeMode; onChange: (value: ThemeMode) => void }) {
  const { t } = useT()
  const options: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
    { value: 'system', label: t('settings.system'), icon: Laptop },
    { value: 'light', label: t('settings.light'), icon: Sun },
    { value: 'dark', label: t('settings.dark'), icon: Moon },
  ]
  return (
    <div className="flex rounded-lg bg-hover p-0.5 dark:bg-black/25">
      {options.map((option) => {
        const Icon = option.icon
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            className={cn(
              'flex flex-1 items-center justify-center gap-1.5 rounded-[7px] px-2 py-1 text-[11.5px] font-medium transition-all',
              value === option.value ? 'bg-panel text-fg shadow-sm' : 'text-muted hover:text-fg',
            )}
          >
            <Icon className="size-3.5" />
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

function LanguageSegment({
  value,
  onChange,
}: {
  value: LanguageMode
  onChange: (value: LanguageMode) => void
}) {
  const { t } = useT()
  const options: { value: LanguageMode; label: string }[] = [
    { value: 'system', label: t('settings.langSystem') },
    { value: 'en', label: t('settings.langEnglish') },
    { value: 'zh', label: t('settings.langChinese') },
  ]
  return (
    <div className="flex rounded-lg bg-hover p-0.5 dark:bg-black/25">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={cn(
            'flex flex-1 items-center justify-center gap-1.5 rounded-[7px] px-2 py-1 text-[11.5px] font-medium transition-all',
            value === option.value ? 'bg-panel text-fg shadow-sm' : 'text-muted hover:text-fg',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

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
  config: { mcpServers: Record<string, unknown> } | null
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useT()
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      title={copied ? t('settings.mcpCopied') : label}
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1400)
        })
      }}
      className="rounded p-1 text-muted transition-colors hover:bg-hover hover:text-fg"
    >
      {copied ? <Check className="size-3.5 text-[#30d158]" /> : <Copy className="size-3.5" />}
    </button>
  )
}

function McpSection() {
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
    <section className="space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
        {t('settings.mcp')}
      </div>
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
            <div className="flex items-center gap-1.5 text-[12.5px] font-medium">
              {status?.running ? t('settings.mcpRunning') : t('settings.mcpStopped')}
              {status?.running ? (
                <span className="size-1.5 rounded-full bg-[#30d158]" aria-hidden />
              ) : null}
            </div>
            <div className="truncate text-[11px] text-muted">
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
              <span className="text-[10px] uppercase tracking-wide text-muted">
                {t('settings.mcpEndpoint')}
              </span>
              <code className="min-w-0 flex-1 truncate text-[11px]">{status.url}</code>
              <CopyButton value={status.url} label={t('settings.mcpCopy')} />
            </div>
            <div className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1">
              <span className="text-[10px] uppercase tracking-wide text-muted">
                {t('settings.mcpToken')}
              </span>
              <code className="min-w-0 flex-1 truncate text-[11px] text-muted">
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
              <span className="ml-auto text-[10.5px] text-muted">
                {status.lastCallAt
                  ? tn('settings.mcpCalls', status.calls)
                  : t('settings.mcpIdle')}
              </span>
            </div>
            <p className="text-[10.5px] leading-relaxed text-muted/80">
              {t('settings.mcpHint')}
              {status.lastCallAt
                ? ` · ${new Date(status.lastCallAt).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}`
                : ''}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-[10.5px] leading-relaxed text-muted/80">
            {t('settings.mcpDesc')}
          </p>
        )}
      </div>
    </section>
  )
}

function TopTasksSection() {
  const { t } = useT()
  const tasks = useAppSelector(selectTasks)
  const projects = useAppSelector(selectProjects)
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])

  const top = useMemo(() => {
    return tasks
      .filter((task) => task.status === 'open')
      .slice()
      .sort((a, b) => {
        if (b.priority !== a.priority) return b.priority - a.priority
        if (a.order !== b.order) return a.order - b.order
        return a.createdAt.localeCompare(b.createdAt)
      })
      .slice(0, 5)
  }, [tasks])

  return (
    <section className="space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
        {t('settings.topTasks')}
      </div>
      {top.length === 0 ? (
        <p className="rounded-xl border border-line bg-hover/40 p-3 text-[11px] text-muted">
          {t('settings.topTasksEmpty')}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {top.map((task, idx) => {
            const project = task.projectId ? projectById.get(task.projectId) : undefined
            return (
              <li
                key={task.id}
                className="flex items-center gap-2 rounded-lg border border-line bg-hover/40 px-2.5 py-1.5 transition-colors hover:bg-hover"
              >
                <span className="w-4 text-center text-[10px] font-medium text-muted tabular-nums">
                  {idx + 1}
                </span>
                <PriorityFlag value={task.priority} size={13} />
                <span className="min-w-0 flex-1 truncate text-[12px]">{task.title}</span>
                {project ? (
                  <span className="shrink-0 text-[10px] text-muted">{project.title}</span>
                ) : (
                  <span className="shrink-0 text-[10px] text-muted/70">{t('settings.noProject')}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function PeerSyncSection() {
  const { locale, t } = useT()
  const [settings, setSettings] = useState<PeerSettings | null>(null)
  const [busy, setBusy] = useState<PeerSyncMode | null>(null)

  useEffect(() => {
    if (!isDesktop) return
    let live = true
    void peerInfo().then((info) => {
      if (live) setSettings(info)
    })
    return () => {
      live = false
    }
  }, [])

  if (!isDesktop) return null

  const patch = async (
    next: Partial<Pick<PeerSettings, 'peers' | 'auto' | 'intervalMinutes'>>,
  ) => {
    setSettings({ ...(settings ?? ({} as PeerSettings)), ...next })
    try {
      setSettings(await setPeer(next))
    } catch {
      // keep what the user typed; the next read reconciles
    }
  }

  const run = async (mode: PeerSyncMode) => {
    setBusy(mode)
    try {
      await runPeerSync(mode)
      setSettings(await peerInfo())
    } finally {
      setBusy(null)
    }
  }

  const last = settings?.lastResult ?? null
  const lastAt = settings?.lastAt ?? last?.at ?? null

  return (
    <section className="space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
        {t('settings.peerSync')}
      </div>
      <p className="text-[10.5px] leading-relaxed text-muted/80">{t('settings.peerSyncHint')}</p>

      <div className="space-y-1.5 rounded-xl border border-line bg-hover/40 p-3">
        <div className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1">
          <span className="text-[10px] uppercase tracking-wide text-muted">
            {t('settings.peerThisDevice')}
          </span>
          <code className="min-w-0 flex-1 truncate text-[11px]" title={settings?.deviceUrl}>
            {settings?.deviceUrl || t('settings.peerOffline')}
          </code>
          {settings?.deviceUrl ? (
            <CopyButton value={settings.deviceUrl} label={t('settings.mcpCopy')} />
          ) : null}
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1">
          <span className="text-[10px] uppercase tracking-wide text-muted">
            {t('settings.mcpToken')}
          </span>
          <code className="min-w-0 flex-1 truncate text-[11px] text-muted">
            {'•'.repeat(12)}
            {settings?.deviceToken.slice(-4) ?? ''}
          </code>
          {settings?.deviceToken ? (
            <CopyButton value={settings.deviceToken} label={t('settings.mcpCopy')} />
          ) : null}
        </div>

        <div className="space-y-1.5 pt-1">
          <div className="text-[10px] uppercase tracking-wide text-muted">{t('settings.peers')}</div>
          {(settings?.peers ?? []).map((peer) => (
            <div key={peer.id} className="space-y-1 rounded-lg border border-line bg-panel px-2 py-1.5">
              <div className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={peer.enabled}
                  onChange={(event) =>
                    void patch({
                      peers: (settings?.peers ?? []).map((item) =>
                        item.id === peer.id ? { ...item, enabled: event.target.checked } : item,
                      ),
                    })
                  }
                  title={t('settings.peerEnabled')}
                />
                <Input
                  value={peer.url}
                  placeholder="http://mini.tailnet.ts.net:7318"
                  onChange={(event) =>
                    void patch({
                      peers: (settings?.peers ?? []).map((item) =>
                        item.id === peer.id ? { ...item, url: event.target.value } : item,
                      ),
                    })
                  }
                  className="h-7 font-mono text-[11px]"
                />
                <button
                  type="button"
                  title={t('settings.peerRemove')}
                  onClick={() =>
                    void patch({ peers: (settings?.peers ?? []).filter((item) => item.id !== peer.id) })
                  }
                  className="rounded p-1 text-muted transition-colors hover:bg-hover hover:text-danger"
                >
                  ×
                </button>
              </div>
              <Input
                type="password"
                value={peer.token}
                placeholder={t('settings.peerTokenPlaceholder')}
                onChange={(event) =>
                  void patch({
                    peers: (settings?.peers ?? []).map((item) =>
                      item.id === peer.id ? { ...item, token: event.target.value } : item,
                    ),
                  })
                }
                className="h-7 font-mono text-[11px]"
              />
              {peer.lastResult ? (
                <div
                  className={cn(
                    'text-[10px]',
                    peer.lastResult.ok ? 'text-muted' : 'text-danger',
                  )}
                >
                  {peer.lastResult.message}
                </div>
              ) : null}
            </div>
          ))}
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void patch({
                peers: [
                  ...(settings?.peers ?? []),
                  {
                    id: `peer_${Date.now().toString(36)}`,
                    url: '',
                    token: '',
                    enabled: true,
                    lastAt: null,
                    lastResult: null,
                  },
                ],
              })
            }
          >
            <Plus className="size-3.5" /> {t('settings.peerAdd')}
          </Button>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <label className="flex items-center gap-1.5 text-[11px] text-muted">
            <input
              type="checkbox"
              checked={settings?.auto ?? false}
              onChange={(event) => void patch({ auto: event.target.checked })}
            />
            {t('settings.peerAuto')}
          </label>
          <input
            type="number"
            min={1}
            max={180}
            value={settings?.intervalMinutes ?? 15}
            onChange={(event) => void patch({ intervalMinutes: Number(event.target.value) })}
            className="h-7 w-14 rounded-md border border-line bg-panel px-1.5 text-[11px] tabular-nums outline-none focus:border-accent/60"
          />
          <span className="text-[10.5px] text-muted">{t('settings.peerMinutes')}</span>
        </div>

        <div className="flex items-center gap-1.5 pt-1">
          <Button variant="secondary" size="sm" onClick={() => void run('both')} disabled={busy !== null}>
            <RefreshCw className={cn('size-3.5', busy === 'both' && 'animate-spin')} />
            {t('settings.peerSyncNow')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void run('pull')} disabled={busy !== null}>
            {t('settings.peerPull')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void run('push')} disabled={busy !== null}>
            {t('settings.peerPush')}
          </Button>
          <span className="ml-auto text-[10.5px] text-muted">
            {lastAt
              ? new Date(lastAt).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
              : t('settings.peerNever')}
          </span>
        </div>

        {last ? (
          <div className={cn('text-[10.5px]', last.ok ? 'text-muted' : 'text-danger')}>
            {last.message}
          </div>
        ) : null}
      </div>
    </section>
  )
}

/**
 * Stage 31 — one row per CLI seat: what the probe found, and the model that
 * session should start with (empty = the CLI's own default).
 */
function SeatSettingsSection() {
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
    <section className="space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
        {t('settings.seats')}
      </div>
      <p className="text-[10.5px] leading-relaxed text-muted/80">{t('settings.seatsHint')}</p>
      {state?.seats.map((seat) => {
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
              <span className="font-mono text-[12.5px] font-medium">{seat.label}</span>
              {seat.version ? (
                <span className="text-[10.5px] text-muted">{seat.version}</span>
              ) : (
                <span className="text-[10.5px] text-muted">{t('seat.missing')}</span>
              )}
              {status === 'login' ? (
                <span className="text-[10.5px] text-warning">{t('seat.login')}</span>
              ) : null}
            </div>
            {seat.installed ? (
              <div className="mt-1.5 space-y-1.5">
                <div>
                  <div className="mb-1 text-[10px] uppercase tracking-wide text-muted">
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
                            'h-7 rounded-md border px-2 text-[11.5px] transition-colors',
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
                  className="h-7 font-mono text-[11px]"
                />
              </div>
            ) : (
              <p className="mt-1 text-[10.5px] text-muted/80">{t('seat.missingHint', { name: seat.label })}</p>
            )}
          </div>
        )
      })}
    </section>
  )
}

/**
 * Stage 32 — what happens when a to-do is created: drop it in the list, or open
 * its detail pane so it can be filled in immediately (the default).
 */
function CreateSection() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const openDetail = useAppSelector((state) => state.ui.createOpenDetail)

  return (
    <section className="space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
        {t('settings.createTask')}
      </div>
      <div className="flex gap-1">
        {[
          { value: true, label: t('settings.createOpenDetail') },
          { value: false, label: t('settings.createInline') },
        ].map((option) => (
          <button
            key={String(option.value)}
            type="button"
            onClick={() => dispatch(uiActions.setCreateOpenDetail(option.value))}
            aria-pressed={openDetail === option.value}
            className={cn(
              'h-7 rounded-md border px-2.5 text-[11.5px] transition-colors',
              openDetail === option.value
                ? 'border-accent/40 bg-accent-soft font-medium text-accent'
                : 'border-line text-soft hover:bg-hover',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="text-[10.5px] leading-relaxed text-muted/80">{t('settings.createTaskHint')}</p>
    </section>
  )
}

function ProjectFoldersSection() {
  const { t } = useT()
  const [roots, setRoots] = useState<string[]>([])
  const [summary, setSummary] = useState<ScanSummary | null>(null)
  const [busy, setBusy] = useState<'scan' | 'adopt' | null>(null)
  const candidates = useMemo(
    () => (summary?.result?.folders ?? []).filter((folder) => !folder.hasFile && folder.hasGit),
    [summary],
  )

  useEffect(() => {
    if (!isDesktop) return
    let live = true
    void projectRoots().then((value) => {
      if (live) setRoots(value)
      if (live && value.length) void scanAndAdopt().then((next) => live && setSummary(next))
    })
    return () => {
      live = false
    }
  }, [])

  if (!isDesktop) return null

  const add = async () => {
    const picked = await addRootFromPicker()
    if (!picked) return
    setRoots(await projectRoots())
    setSummary(await scanAndAdopt())
  }

  const remove = async (root: string) => {
    setRoots(await setProjectRoots(roots.filter((item) => item !== root)))
  }

  const scan = async () => {
    setBusy('scan')
    try {
      setSummary(await scanAndAdopt())
    } finally {
      setBusy(null)
    }
  }

  const adopt = async () => {
    setBusy('adopt')
    try {
      await adoptAllProjects()
      setSummary(await scanAndAdopt())
    } finally {
      setBusy(null)
    }
  }

  const writeOne = async (path: string, key: string) => {
    await writeProjectFile(path, key)
    setSummary(await scanAndAdopt())
  }

  return (
    <section className="space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
        {t('settings.projectFolders')}
      </div>
      <p className="text-[10.5px] leading-relaxed text-muted/80">{t('settings.projectFoldersHint')}</p>

      <div className="space-y-1">
        {roots.length === 0 ? (
          <p className="rounded-lg border border-line bg-hover/40 px-2.5 py-2 text-[11px] text-muted">
            {t('settings.projectFoldersEmpty')}
          </p>
        ) : (
          roots.map((root) => (
            <div
              key={root}
              className="flex items-center gap-2 rounded-lg border border-line bg-hover/40 px-2.5 py-1.5"
            >
              <FolderOpen className="size-3.5 shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={root}>
                {root.replace(/^\/Users\/[^/]+/, '~')}
              </span>
              <Button variant="ghost" size="icon-sm" onClick={() => void remove(root)} title={t('settings.projectFoldersRemove')}>
                ×
              </Button>
            </div>
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="secondary" size="sm" onClick={() => void add()}>
          <FolderOpen className="size-3.5" />
          {t('settings.projectFoldersAdd')}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => void scan()} disabled={busy !== null || roots.length === 0}>
          <RefreshCw className={cn('size-3.5', busy === 'scan' && 'animate-spin')} />
          {t('settings.projectFoldersScan')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void adopt()} disabled={busy !== null}>
          {t('settings.projectFoldersAdopt')}
        </Button>
      </div>

      {summary?.error ? (
        <p className="text-[10.5px] text-danger">{summary.error}</p>
      ) : summary ? (
        <p className="text-[10.5px] text-muted">
          {t('settings.projectFoldersResult', {
            visited: summary.result?.visited ?? 0,
            created: summary.created,
            updated: summary.updated,
          })}
        </p>
      ) : null}

      {candidates.length > 0 ? (
        <div className="space-y-1 rounded-lg border border-dashed border-line p-2">
          <div className="text-[10.5px] text-muted">{t('settings.projectFoldersCandidates')}</div>
          {candidates.slice(0, 6).map((folder) => (
            <div key={folder.path} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-mono text-[10.5px]" title={folder.path}>
                {folder.path.replace(/^\/Users\/[^/]+/, '~')}
              </span>
              <Button variant="ghost" size="sm" onClick={() => void writeOne(folder.path, folder.key)}>
                {t('settings.projectFoldersWrite')}
              </Button>
            </div>
          ))}
          {candidates.length > 6 ? (
            <div className="text-[10px] text-muted/70">+{candidates.length - 6}</div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

export function SettingsDialog() {
  const dispatch = useAppDispatch()
  const { locale, t, tn } = useT()
  const open = useAppSelector((state) => state.ui.settingsOpen)
  const theme = useAppSelector((state) => state.ui.theme)
  const palette = useAppSelector((state) => state.ui.palette)
  const language = useAppSelector((state) => state.ui.language)
  const sync = useAppSelector((state) => state.sync)
  const counts = useAppSelector(selectCounts)
  const projects = useAppSelector(selectProjects)
  const tags = useAppSelector(selectTags)
  const [version, setVersion] = useState('0.1.0')
  // Stage 13 — what SQLite actually holds; read when the panel opens.
  const [db, setDb] = useState<DbInfo | null>(null)

  useEffect(() => {
    if (!isDesktop) return
    void tiny.app.info().then((info) => setVersion(info.version))
  }, [])

  useEffect(() => {
    if (!open) return
    let live = true
    void call<DbInfo | null>('db:info')
      .then((info) => {
        if (live) setDb(info ?? null)
      })
      .catch(() => {
        if (live) setDb(null)
      })
    return () => {
      live = false
    }
  }, [open])

  const reveal = () => {
    if (!sync.path) return
    const folder = sync.path.replace(/\/[^/]+$/, '')
    void call('reveal', { path: folder })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => dispatch(uiActions.setSettingsOpen(next))}>
      <DialogContent title={t('settings.title')} description={t('settings.description')} className="w-[min(92vw,460px)]">
        <div className="space-y-5 px-5 pb-5 pt-2">
          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{t('settings.appearance')}</div>
            <Segment value={theme} onChange={(value) => dispatch(uiActions.setTheme(value))} />
          </section>

          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{t('settings.palette')}</div>
            <PalettePicker value={palette} onChange={(value) => dispatch(uiActions.setPalette(value))} />
            <p className="text-[10.5px] leading-relaxed text-muted/80">{t('settings.paletteHint')}</p>
          </section>

          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{t('settings.language')}</div>
            <LanguageSegment value={language} onChange={(value) => dispatch(uiActions.setLanguage(value))} />
          </section>

          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
              {t('settings.storage')}
            </div>
            <div className="rounded-xl border border-line bg-hover/40 p-3">
              <div className="flex items-center gap-2">
                <div className="flex size-7 items-center justify-center rounded-lg bg-hover text-muted">
                  <HardDrive className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium">
                    {sync.mode === 'local' ? t('settings.localStorage') : t('settings.browserPreview')}
                  </div>
                  <div className="truncate text-[11px] text-muted" title={sync.path ?? undefined}>
                    {sync.path ?? t('settings.browserPreviewDesc')}
                  </div>
                  {db ? (
                    <div className="mt-0.5 truncate text-[10.5px] text-muted/80" title={db.path}>
                      {t('settings.dbLine', {
                        rows: Object.values(db.rows).reduce((sum, n) => sum + n, 0),
                        kb: Math.max(1, Math.round(db.sizeBytes / 1024)),
                      })}
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="mt-2.5 flex items-center gap-1.5">
                <Button variant="secondary" size="sm" onClick={() => void syncNow()}>
                  <RefreshCw className={cn('size-3.5', sync.status === 'saving' && 'animate-spin')} />
                  {t('settings.syncNow')}
                </Button>
                <Button variant="ghost" size="sm" onClick={reveal} disabled={!sync.path}>
                  <FolderOpen className="size-3.5" />
                  {t('settings.showInFinder')}
                </Button>
                <span className="ml-auto text-[10.5px] text-muted">
                  {sync.lastSavedAt
                    ? t('settings.synced', {
                        time: new Date(sync.lastSavedAt).toLocaleTimeString(locale, {
                          hour: 'numeric',
                          minute: '2-digit',
                        }),
                      })
                    : t('settings.notSynced')}
                </span>
              </div>
              {sync.remoteUpdates > 0 ? (
                <div className="mt-1.5 text-[10.5px] text-muted">
                  {tn('settings.merged', sync.remoteUpdates)}
                </div>
              ) : null}
            </div>
          </section>

          <PeerSyncSection />

          <CreateSection />

          <SeatSettingsSection />

          <McpSection />

          <ProjectFoldersSection />

          <TopTasksSection />

          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{t('settings.data')}</div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: t('settings.openTodos'), value: counts.inbox + counts.today + counts.upcoming + counts.anytime + counts.someday },
                { label: t('settings.completed'), value: counts.logbook },
                { label: t('settings.projects'), value: projects.length },
                { label: t('settings.tags'), value: tags.length },
              ].map((stat) => (
                <div key={stat.label} className="rounded-lg border border-line bg-panel px-2.5 py-2">
                  <div className="text-[16px] font-semibold tabular-nums leading-tight">{stat.value}</div>
                  <div className="text-[10.5px] text-muted">{stat.label}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="flex items-center justify-between border-t border-line pt-3 text-[11px] text-muted">
            <span>
              {t('settings.builtWith', { version })}
            </span>
            <button
              type="button"
              onClick={() => openExternal('https://tinyjs.app')}
              className="flex items-center gap-1 transition-colors hover:text-fg"
            >
              tinyjs.app <ExternalLink className="size-3" />
            </button>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
