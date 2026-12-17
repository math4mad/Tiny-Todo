import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { useT } from '@/i18n'
import { Dialog, DialogContent } from './ui/dialog'
import { useCloseSettings } from '@/hooks/useOverlayRoutes'
import { SETTINGS_SECTIONS, type SettingsSectionId } from './settings/registry'
import { SettingsNav } from './settings/SettingsNav'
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
import { DefaultModelSettings } from './settings/DefaultModelSettings'
import { AssistantSettings } from './settings/AssistantSettings'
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
    case 'defaultModel':
      return <DefaultModelSettings />
    case 'assistant':
      return <AssistantSettings />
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
  const closeSettings = useCloseSettings()
  const open = useAppSelector((state) => state.ui.settingsOpen)
  // 分区住在 store 里：命令面板「设置 · 快捷键」要能直接落到某一页。
  const requested = useAppSelector((state) => state.ui.settingsSection)
  const active = SETTINGS_SECTIONS.find((section) => section.id === requested)?.id ?? 'appearance'
  const [flash, setFlash] = useState<SettingsSectionId | null>(null)
  const timerRef = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    [],
  )

  const select = (id: SettingsSectionId, fromSearch: boolean) => {
    dispatch(uiActions.setSettingsSection(id))
    if (!fromSearch) return
    setFlash(id)
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setFlash(null), 900)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) dispatch(uiActions.setSettingsOpen(true))
        else closeSettings()
      }}
    >
      <DialogContent
        title={t('settings.title')}
        description={t('settings.description')}
        className="w-[min(94vw,820px)]"
      >
        <div className="flex h-[min(70vh,620px)] border-t border-line">
          <SettingsNav active={active} onSelect={select} />

          <div
            data-route-scroll="settings"
            className={cn(
              'min-w-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 pt-4 transition-colors duration-500',
              flash === active && 'bg-accent-soft/40',
            )}
          >
            <SectionPanel id={active} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
