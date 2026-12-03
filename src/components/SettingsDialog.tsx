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
import { uiActions, type LanguageMode, type ThemeMode } from '@/store/uiSlice'
import { selectCounts, selectTags, selectProjects } from '@/store/selectors'
import { syncNow } from '@/lib/sync'
import { isDesktop, call, openExternal } from '@/lib/bridge'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { useT } from '@/i18n'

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

export function SettingsDialog() {
  const dispatch = useAppDispatch()
  const { locale, t, tn } = useT()
  const open = useAppSelector((state) => state.ui.settingsOpen)
  const theme = useAppSelector((state) => state.ui.theme)
  const language = useAppSelector((state) => state.ui.language)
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
      <DialogContent title={t('settings.title')} description={t('settings.description')} className="w-[min(92vw,460px)]">
        <div className="space-y-5 px-5 pb-5 pt-2">
          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{t('settings.appearance')}</div>
            <Segment value={theme} onChange={(value) => dispatch(uiActions.setTheme(value))} />
          </section>

          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{t('settings.language')}</div>
            <LanguageSegment value={language} onChange={(value) => dispatch(uiActions.setLanguage(value))} />
          </section>

          <section className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{t('settings.icloud')}</div>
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
                      ? t('settings.icloud')
                      : sync.mode === 'local'
                        ? t('settings.localStorage')
                        : t('settings.browserPreview')}
                  </div>
                  <div className="truncate text-[11px] text-muted" title={sync.path ?? undefined}>
                    {sync.path ?? t('settings.browserPreviewDesc')}
                  </div>
                </div>
                {sync.mode === 'icloud' ? <Check className="size-4 text-[#30d158]" /> : null}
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
