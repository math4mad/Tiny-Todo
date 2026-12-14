import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { useT } from '@/i18n'
import { Dialog, DialogContent } from './ui/dialog'
import { SETTINGS_SECTIONS, type SettingsSectionId } from './settings/registry'
import { AppearanceSettings, LanguageSettings } from './settings/AppearanceSettings'
import { GeneralSettings } from './settings/GeneralSettings'
import { NotificationSettings } from './settings/NotificationSettings'
import { StorageSettings } from './settings/StorageSettings'
import { AuditSettings } from './settings/AuditSettings'
import { RuntimeSettings } from './settings/RuntimeSettings'
import { SyncSettings } from './settings/SyncSettings'
import { ShortcutSettings } from './settings/ShortcutSettings'
import { MarkdownSettings } from './settings/MarkdownSettings'
import { AgentSettings } from './settings/AgentSettings'
import { ProjectSettings } from './settings/ProjectSettings'
import { AboutSettings } from './settings/AboutSettings'

function SectionPanel({ id }: { id: SettingsSectionId }) {
  switch (id) {
    case 'appearance':
      return <AppearanceSettings />
    case 'language':
      return <LanguageSettings />
    case 'general':
      return <GeneralSettings />
    case 'notifications':
      return <NotificationSettings />
    case 'storage':
      return <StorageSettings />
    case 'audit':
      return <AuditSettings />
    case 'runtime':
      return <RuntimeSettings />
    case 'sync':
      return <SyncSettings />
    case 'agent':
      return <AgentSettings />
    case 'projects':
      return <ProjectSettings />
    case 'markdown':
      return <MarkdownSettings />
    case 'shortcuts':
      return <ShortcutSettings />
    case 'about':
      return <AboutSettings />
  }
}

export function SettingsDialog() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const open = useAppSelector((state) => state.ui.settingsOpen)
  // 分区住在 store 里：命令面板「设置 · 快捷键」要能直接落到某一页。
  const requested = useAppSelector((state) => state.ui.settingsSection)
  const active = SETTINGS_SECTIONS.find((section) => section.id === requested)?.id ?? 'appearance'

  return (
    <Dialog open={open} onOpenChange={(next) => dispatch(uiActions.setSettingsOpen(next))}>
      <DialogContent
        title={t('settings.title')}
        description={t('settings.description')}
        className="w-[min(94vw,820px)]"
      >
        <div className="flex h-[min(70vh,620px)] border-t border-line">
          <nav
            aria-label={t('settings.title')}
            className="w-44 shrink-0 overflow-y-auto border-r border-line p-2"
          >
            <div className="space-y-0.5">
              {SETTINGS_SECTIONS.map((section) => {
                const Icon = section.icon
                const selected = active === section.id
                return (
                  <button
                    key={section.id}
                    type="button"
                    aria-current={selected ? 'page' : undefined}
                    onClick={() => dispatch(uiActions.setSettingsSection(section.id))}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] transition-colors',
                      selected
                        ? 'bg-accent-soft font-medium text-accent'
                        : 'text-soft hover:bg-hover hover:text-fg',
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{t(section.labelKey)}</span>
                  </button>
                )
              })}
            </div>
          </nav>

          <div className="min-w-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 pt-4">
            <SectionPanel id={active} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
