import { useEffect, useState } from 'react'
import { History, RotateCcw, Save } from 'lucide-react'
import { useAppDispatch } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { useT } from '@/i18n'
import { call, isDesktop } from '@/lib/bridge'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { SettingsSection } from './shared'

/** 与 backend/backup.ts 的 SnapshotInfo / BackupSummary 对齐。 */
interface SnapshotInfo {
  name: string
  path: string
  date: string
  time: string | null
  label: string | null
  sizeBytes: number
}

interface BackupSummary {
  dir: string | null
  retentionDays: number
  snapshots: SnapshotInfo[]
}

interface RestoreOutcome {
  ok: boolean
  error?: string
  summary: BackupSummary
}

const RETENTION_CHOICES = [1, 3, 7, 14, 30, 90]

function todayKey(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/**
 * P0-2 — 数据与备份：最近快照、保留天数、立即备份与一键恢复。
 *
 * 快照由后端每天打开应用时自动生成；这里只发 tiny API 调用并展示结果，
 * 恢复成功后后端会推送新的 library，页面照常合并。
 */
export function BackupSettings() {
  const dispatch = useAppDispatch()
  const { t, tn } = useT()
  const [summary, setSummary] = useState<BackupSummary | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    if (!isDesktop) return
    let live = true
    void call<BackupSummary>('backup:list')
      .then((next) => {
        if (live) setSummary(next ?? null)
      })
      .catch(() => {
        // 快照不可用时保持空态，存储面板本身仍然可用
      })
    return () => {
      live = false
    }
  }, [])

  const toast = (message: string) =>
    dispatch(uiActions.showToast({ message }))

  const fail = (error: unknown) =>
    toast(
      t('settings.backupFailed', {
        error: error instanceof Error ? error.message : String(error),
      }),
    )

  const backupNow = () => {
    setBusy('snapshot')
    void call<BackupSummary>('backup:snapshot')
      .then((next) => {
        if (next) setSummary(next)
        toast(t('settings.backupDone'))
      })
      .catch(fail)
      .finally(() => setBusy(null))
  }

  const changeRetention = (days: number) => {
    setBusy('retention')
    void call<BackupSummary>('backup:retention', { days })
      .then((next) => {
        if (next) setSummary(next)
      })
      .catch(fail)
      .finally(() => setBusy(null))
  }

  const restore = async (snapshot: SnapshotInfo) => {
    const title = t('settings.backupConfirmTitle')
    const detail = t('settings.backupConfirmDetail', { name: snapshot.name })
    const ok = isDesktop
      ? await tiny.dialog.confirm(title, { detail, ok: t('settings.backupRestore') })
      : window.confirm(`${title}\n\n${detail}`)
    if (!ok) return

    setBusy(snapshot.name)
    try {
      const result = await call<RestoreOutcome>('backup:restore', { name: snapshot.name })
      if (result?.summary) setSummary(result.summary)
      if (!result?.ok) throw new Error(result?.error ?? 'unknown error')
      toast(t('settings.backupRestored', { name: snapshot.name }))
    } catch (error) {
      fail(error)
    } finally {
      setBusy(null)
    }
  }

  if (!isDesktop) return null

  const snapshots = summary?.snapshots ?? []
  const retention = summary?.retentionDays ?? 7
  const choices = [...new Set([...RETENTION_CHOICES, retention])].sort((a, b) => a - b)
  const today = todayKey()

  return (
    <SettingsSection
      titleKey="settings.backups"
      hintKey="settings.hintBackups"
      scope="mixed"
      action={
        <Button
          variant="secondary"
          size="sm"
          disabled={busy !== null}
          onClick={backupNow}
        >
          <Save className={cn('size-3.5', busy === 'snapshot' && 'animate-pulse')} />
          {t('settings.backupNow')}
        </Button>
      }
    >
      <div className="rounded-xl border border-line bg-hover/40 p-3">
        <div className="flex items-center gap-2 text-[11px]">
          <span className="text-muted">{t('settings.backupRetention')}</span>
          <select
            value={retention}
            disabled={busy !== null}
            onChange={(event) => changeRetention(Number(event.target.value))}
            className="h-6 rounded-md border border-line bg-panel px-1.5 text-[11px] outline-none disabled:opacity-60"
          >
            {choices.map((days) => (
              <option key={days} value={days}>
                {tn('settings.backupDays', days)}
              </option>
            ))}
          </select>
          <span className="ml-auto text-[10.5px] text-muted">
            {tn('settings.backupCount', snapshots.length)}
          </span>
        </div>

        {snapshots.length === 0 ? (
          <p className="mt-2 text-[11px] text-muted">{t('settings.backupEmpty')}</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {snapshots.map((snapshot) => (
              <li
                key={snapshot.name}
                className="flex items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5"
              >
                <History className="size-3.5 shrink-0 text-muted" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[11.5px] tabular-nums">
                      {snapshot.date}
                      {snapshot.time ? ` ${snapshot.time}` : ''}
                    </span>
                    {snapshot.label ? (
                      <span className="shrink-0 rounded bg-hover px-1 py-px text-[9.5px] text-muted">
                        {t(
                          snapshot.label === 'before-rebuild'
                            ? 'settings.backupBeforeRebuild'
                            : 'settings.backupBeforeRestore',
                        )}
                      </span>
                    ) : null}
                    {snapshot.date === today ? (
                      <span className="shrink-0 rounded bg-accent-soft px-1 py-px text-[9.5px] text-accent">
                        {t('settings.backupToday')}
                      </span>
                    ) : null}
                  </div>
                  <div className="truncate text-[10px] text-muted" title={snapshot.name}>
                    {snapshot.name} ·{' '}
                    {t('settings.backupSize', {
                      kb: Math.max(1, Math.round(snapshot.sizeBytes / 1024)),
                    })}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void restore(snapshot)}
                >
                  <RotateCcw className={cn('size-3.5', busy === snapshot.name && 'animate-spin')} />
                  {busy === snapshot.name
                    ? t('settings.backupRestoring')
                    : t('settings.backupRestore')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SettingsSection>
  )
}
