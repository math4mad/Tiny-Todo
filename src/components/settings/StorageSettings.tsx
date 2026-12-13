import { useEffect, useState } from 'react'
import { FolderOpen, HardDrive, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppSelector } from '@/store/hooks'
import { selectCounts, selectProjects, selectTags } from '@/store/selectors'
import { syncNow } from '@/lib/sync'
import { call, isDesktop } from '@/lib/bridge'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { SettingsSection } from './shared'
import { ScopeBadge } from './ScopeBadge'
import { BackupSettings } from './BackupSettings'

/** Stage 13 — the payload of the backend's `db:info`. */
interface DbInfo {
  path: string
  schema: number
  rows: Record<string, number>
  sizeBytes: number
  journalMode: string
}

export function StorageSettings() {
  const { locale, t, tn } = useT()
  const [db, setDb] = useState<DbInfo | null>(null)
  const sync = useAppSelector((state) => state.sync)
  const counts = useAppSelector(selectCounts)
  const projects = useAppSelector(selectProjects)
  const tags = useAppSelector(selectTags)

  useEffect(() => {
    if (!isDesktop) return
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
  }, [])

  const reveal = () => {
    if (!sync.path) return
    const folder = sync.path.replace(/\/[^/]+$/, '')
    void call('reveal', { path: folder })
  }

  const stats = [
    {
      label: t('settings.openTodos'),
      value: counts.inbox + counts.today + counts.upcoming + counts.anytime + counts.someday,
    },
    { label: t('settings.completed'), value: counts.logbook },
    { label: t('settings.projects'), value: projects.length },
    { label: t('settings.tags'), value: tags.length },
  ]

  return (
    <div className="space-y-5">
      <SettingsSection
        titleKey="settings.storage"
        hintKey="settings.hintStorage"
        scope="mixed"
      >
        <div className="rounded-xl border border-line bg-hover/40 p-3">
          <div className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-lg bg-hover text-muted">
              <HardDrive className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[12.5px] font-medium">
                {sync.mode === 'local' ? t('settings.localStorage') : t('settings.browserPreview')}
                <ScopeBadge scope="device" className="ml-1" />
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
      </SettingsSection>

      <SettingsSection titleKey="settings.data" scope="sync">
        <div className="grid grid-cols-2 gap-2">
          {stats.map((stat) => (
            <div key={stat.label} className="rounded-lg border border-line bg-panel px-2.5 py-2">
              <div className="text-[16px] font-semibold tabular-nums leading-tight">{stat.value}</div>
              <div className="text-[10.5px] text-muted">{stat.label}</div>
            </div>
          ))}
        </div>
      </SettingsSection>

      <BackupSettings />
    </div>
  )
}
