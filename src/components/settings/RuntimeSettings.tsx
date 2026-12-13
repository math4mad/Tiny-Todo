import { useEffect, useState, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import type { RuntimeStatus } from '@/shared/health'
import { useT } from '@/i18n'
import { call, isDesktop } from '@/lib/bridge'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { SettingsSection } from './shared'

/** Bytes as `1.2 KB` — the same ladder the file viewer uses. */
function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** `2h 14m`, `3m 08s`, `42s` — compact enough for a stat row. */
function duration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}s`
  return `${seconds}s`
}

function clock(at: string, locale: string): string {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return at
  return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function Card({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-hover/40 px-3 py-2.5">
      <div className="text-[10px] font-medium uppercase tracking-[0.07em] text-muted/80">{label}</div>
      <div className="mt-1.5 space-y-1 text-[11.5px]">{children}</div>
    </div>
  )
}

function Row({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="shrink-0 text-[10.5px] text-muted">{label}</span>
      <span className={cn('min-w-0 flex-1 truncate text-right', mono && 'font-mono text-[10.5px]')}>
        {value}
      </span>
    </div>
  )
}

const POLL_MS = 5000

/**
 * P1-1 — 运行状态（只读）。
 *
 * The same payload `GET /health` serves on the MCP and peer listeners, shown in
 * Settings: version/schema/uptime, database path+size+rows, MCP and peer
 * listeners, seat threads, task counters, write queue and the recent runtime
 * log. Nothing here is editable — this page answers "where is it stuck?".
 */
export function RuntimeSettings() {
  const { t, locale } = useT()
  const [status, setStatus] = useState<RuntimeStatus | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(true)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    if (!isDesktop) return
    let cancelled = false
    const load = () => {
      call<RuntimeStatus>('runtime:status')
        .then((next) => {
          if (cancelled) return
          setStatus(next ?? null)
          setFailed(false)
        })
        .catch(() => {
          if (!cancelled) setFailed(true)
        })
        .finally(() => {
          if (!cancelled) setBusy(false)
        })
    }
    load()
    // A status page that only updates on click is useless while debugging a
    // stuck seat, so it polls while open and stops when the dialog closes.
    const timer = setInterval(load, POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [reloads])

  if (!isDesktop) {
    return <p className="text-[11px] text-muted">{t('settings.runtimeUnavailable')}</p>
  }

  const rowsTotal = status ? Object.values(status.database.rows).reduce((sum, n) => sum + n, 0) : 0

  return (
    <SettingsSection
      titleKey="settings.runtimeTitle"
      hintKey="settings.hintRuntime"
      scope="host"
      action={
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            setReloads((count) => count + 1)
          }}
        >
          <RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />
          {t('settings.runtimeRefresh')}
        </Button>
      }
    >
      {failed && !status ? (
        <p className="text-[11px] text-danger">{t('settings.runtimeError')}</p>
      ) : null}

      {status ? (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <Card label={t('settings.runtimeHealth')}>
              <Row
                label={t('settings.runtimeState')}
                value={
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5',
                      status.ok ? 'text-[#30d158]' : 'text-danger',
                    )}
                  >
                    <span
                      className={cn(
                        'size-1.5 rounded-full',
                        status.ok ? 'bg-[#30d158]' : 'bg-danger',
                      )}
                    />
                    {status.ok ? t('settings.runtimeHealthy') : t('settings.runtimeDegraded')}
                  </span>
                }
              />
              <Row label={t('settings.runtimeVersion')} value={`v${status.version}`} />
              <Row label={t('settings.runtimeSchema')} value={status.schema || '—'} />
              <Row label={t('settings.runtimeUptime')} value={duration(status.uptimeMs)} />
            </Card>

            <Card label={t('settings.runtimeDatabase')}>
              <Row
                label={t('settings.runtimePath')}
                mono
                value={status.database.path ?? '—'}
              />
              <Row label={t('settings.runtimeSize')} value={sizeLabel(status.database.sizeBytes)} />
              <Row label={t('settings.runtimeRows')} value={rowsTotal} />
              <Row label={t('settings.runtimeWrites')} value={status.queue.writes} />
            </Card>

            <Card label="MCP">
              <Row
                label={t('settings.runtimeState')}
                value={
                  status.mcp.running ? t('settings.runtimeMcpOn') : t('settings.runtimeMcpOff')
                }
              />
              <Row label={t('settings.runtimePort')} value={status.mcp.port ?? '—'} />
              <Row label={t('settings.runtimeProtocol')} value={status.protocol} mono />
            </Card>

            <Card label={t('settings.runtimePeer')}>
              <Row
                label={t('settings.runtimeState')}
                value={status.peer.port ?? t('settings.runtimePeerOff')}
              />
              <Row label={t('settings.runtimePeers')} value={status.peer.peers} />
              <Row
                label={t('settings.runtimeLastSync')}
                value={
                  status.peer.lastAt
                    ? `${clock(status.peer.lastAt, locale)}${status.peer.lastOk === false ? ' ⚠' : ''}`
                    : t('settings.runtimeNever')
                }
              />
            </Card>

            <Card label={t('settings.runtimeSeats')}>
              <p className="text-[11.5px]">
                {t('settings.runtimeSeatsLine', {
                  sessions: status.seats.sessions,
                  active: status.seats.active,
                })}
              </p>
            </Card>

            <Card label={t('settings.runtimeTasks')}>
              <p className="text-[11.5px]">
                {t('settings.runtimeTasksLine', {
                  open: status.tasks.open,
                  doing: status.tasks.doing,
                  running: status.tasks.running,
                })}
              </p>
            </Card>
          </div>

          <div className="rounded-xl border border-line bg-hover/40">
            <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
              <span className="text-[10px] font-medium uppercase tracking-[0.07em] text-muted/80">
                {t('settings.runtimeLogs')}
              </span>
              <span className="text-[10px] text-muted/60">{t('settings.runtimeAuto')}</span>
            </div>
            {status.logs.length === 0 ? (
              <p className="px-3 py-3 text-[11px] text-muted">{t('settings.runtimeLogsEmpty')}</p>
            ) : (
              <ul className="max-h-56 divide-y divide-line overflow-y-auto overscroll-contain">
                {status.logs.map((line, index) => (
                  <li
                    key={`${line.at}-${line.scope}-${index}`}
                    className="flex items-baseline gap-2 px-3 py-1.5"
                  >
                    <time
                      className="shrink-0 text-[10px] tabular-nums text-muted/70"
                      dateTime={line.at}
                    >
                      {clock(line.at, locale)}
                    </time>
                    <span className="w-14 shrink-0 truncate text-[10px] text-muted" title={line.scope}>
                      {line.scope}
                    </span>
                    <span
                      className={cn(
                        'min-w-0 flex-1 break-words text-[11px]',
                        line.level === 'error'
                          ? 'text-danger'
                          : line.level === 'warn'
                            ? 'text-warning'
                            : 'text-soft',
                      )}
                    >
                      {line.message}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </SettingsSection>
  )
}
