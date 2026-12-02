import { useEffect, useState } from 'react'
import {
  Check,
  Cloud,
  FolderOpen,
  HardDrive,
  Laptop,
  Moon,
  RefreshCw,
  Sun,
  ExternalLink,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions, type ThemeMode } from '@/store/uiSlice'
import { selectCounts, selectTags, selectProjects } from '@/store/selectors'
import { syncNow } from '@/lib/sync'
import { isDesktop, call, openExternal } from '@/lib/bridge'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'

function Segment({ value, onChange }: { value: ThemeMode; onChange: (value: ThemeMode) => void }) {
  const options: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
    { value: 'system', label: 'System', icon: Laptop },
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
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

export function SettingsDialog() {
  const dispatch = useAppDispatch()
  const open = useAppSelector((state) => state.ui.settingsOpen)
  const theme = useAppSelector((state) => state.ui.theme)
  const sync = useAppSelector((state) => state.sync)
  const counts = useAppSelector(selectCounts)
  const projects = useAppSelector(selectProjects)
  const tags = useAppSelector(selectTags)
  const [version, setVersion] = useState('0.1.0')

  useEffect(() => {
    if (!isDesktop) return
    void tiny.app.info().then((info) => setVersion(info.version))
  }, [])

  const reveal = () => {
    if (!sync.path) return
    const folder = sync.path.replace(/\/[^/]+$/, '')
    void call('reveal', { path: folder })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => dispatch(uiActions.setSettingsOpen(next))}>
      <DialogContent title="Settings" description="Preferences, sync and data" className="w-[min(92vw,460px)]">
        <div className="space-y-5 px-5 pb-5 pt-2">
          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">Appearance</div>
            <Segment value={theme} onChange={(value) => dispatch(uiActions.setTheme(value))} />
          </section>

          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">iCloud Sync</div>
            <div className="rounded-xl border border-line bg-hover/40 p-3">
              <div className="flex items-center gap-2">
                <div
                  className={cn(
                    'flex size-7 items-center justify-center rounded-lg',
                    sync.mode === 'icloud' ? 'bg-[#0a84ff]/12 text-[#0a84ff]' : 'bg-hover text-muted',
                  )}
                >
                  {sync.mode === 'icloud' ? <Cloud className="size-4" /> : <HardDrive className="size-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium">
                    {sync.mode === 'icloud'
                      ? 'iCloud Drive'
                      : sync.mode === 'local'
                        ? 'Local storage'
                        : 'Browser preview'}
                  </div>
                  <div className="truncate text-[11px] text-muted" title={sync.path ?? undefined}>
                    {sync.path ?? 'Desktop sync is unavailable in a browser tab.'}
                  </div>
                </div>
                {sync.mode === 'icloud' ? <Check className="size-4 text-[#30d158]" /> : null}
              </div>

              <div className="mt-2.5 flex items-center gap-1.5">
                <Button variant="secondary" size="sm" onClick={() => void syncNow()}>
                  <RefreshCw className={cn('size-3.5', sync.status === 'saving' && 'animate-spin')} />
                  Sync now
                </Button>
                <Button variant="ghost" size="sm" onClick={reveal} disabled={!sync.path}>
                  <FolderOpen className="size-3.5" />
                  Show in Finder
                </Button>
                <span className="ml-auto text-[10.5px] text-muted">
                  {sync.lastSavedAt
                    ? `Synced ${new Date(sync.lastSavedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                    : 'Not synced yet'}
                </span>
              </div>
              {sync.remoteUpdates > 0 ? (
                <div className="mt-1.5 text-[10.5px] text-muted">
                  {sync.remoteUpdates} update{sync.remoteUpdates === 1 ? '' : 's'} merged from another device
                </div>
              ) : null}
            </div>
          </section>

          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">Data</div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Open to-dos', value: counts.inbox + counts.today + counts.upcoming + counts.anytime + counts.someday },
                { label: 'Completed', value: counts.logbook },
                { label: 'Projects', value: projects.length },
                { label: 'Tags', value: tags.length },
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
              Todo {version} · built with tinyjs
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
