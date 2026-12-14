import {
  Activity,
  FileCode2,
  Bell,
  Bot,
  FolderKanban,
  HardDrive,
  Keyboard,
  Languages,
  ListChecks,
  Palette,
  RefreshCw,
  ScrollText,
  Settings2,
  type LucideIcon,
} from 'lucide-react'
import type { MessageKey } from '@/i18n'

/**
 * 设置项的作用域：
 * - device：只写入本机 uiSlice，不同步
 * - sync：写入 library，会随同步到其他设备
 * - host：作用于本机后端/主机（CLI、MCP、项目目录）
 * - mixed：同一分区里同时存在设备级与同步级数据
 */
export type SettingScope = 'device' | 'sync' | 'host' | 'mixed' | 'none'

export type SettingsSectionId =
  | 'appearance'
  | 'language'
  | 'general'
  | 'notifications'
  | 'storage'
  | 'audit'
  | 'runtime'
  | 'sync'
  | 'agent'
  | 'projects'
  | 'markdown'
  | 'shortcuts'
  | 'about'

export interface SettingsSectionDef {
  id: SettingsSectionId
  labelKey: MessageKey
  hintKey: MessageKey
  scope: SettingScope
  icon: LucideIcon
}

/** 设置导航的单一事实源：新增分区只改这里和对应面板。 */
export const SETTINGS_SECTIONS: SettingsSectionDef[] = [
  {
    id: 'appearance',
    labelKey: 'settings.appearance',
    hintKey: 'settings.hintAppearance',
    scope: 'device',
    icon: Palette,
  },
  {
    id: 'language',
    labelKey: 'settings.language',
    hintKey: 'settings.hintLanguage',
    scope: 'device',
    icon: Languages,
  },
  {
    id: 'general',
    labelKey: 'settings.navGeneral',
    hintKey: 'settings.hintGeneral',
    scope: 'device',
    icon: ListChecks,
  },
  {
    id: 'notifications',
    labelKey: 'settings.navNotifications',
    hintKey: 'settings.hintNotifications',
    scope: 'device',
    icon: Bell,
  },
  {
    id: 'storage',
    labelKey: 'settings.navStorage',
    hintKey: 'settings.hintStorage',
    scope: 'mixed',
    icon: HardDrive,
  },
  {
    id: 'audit',
    labelKey: 'settings.navAudit',
    hintKey: 'settings.hintAudit',
    scope: 'host',
    icon: ScrollText,
  },
  {
    id: 'runtime',
    labelKey: 'settings.navRuntime',
    hintKey: 'settings.hintRuntime',
    scope: 'host',
    icon: Activity,
  },
  {
    id: 'sync',
    labelKey: 'settings.navSync',
    hintKey: 'settings.hintSync',
    scope: 'device',
    icon: RefreshCw,
  },
  {
    id: 'agent',
    labelKey: 'settings.navAgent',
    hintKey: 'settings.hintAgent',
    scope: 'host',
    icon: Bot,
  },
  {
    id: 'projects',
    labelKey: 'settings.navProjects',
    hintKey: 'settings.hintProjects',
    scope: 'host',
    icon: FolderKanban,
  },
  {
    id: 'markdown',
    labelKey: 'settings.navMarkdown',
    hintKey: 'settings.hintMarkdown',
    scope: 'device',
    icon: FileCode2,
  },
  {
    id: 'shortcuts',
    labelKey: 'settings.navShortcuts',
    hintKey: 'settings.hintShortcuts',
    scope: 'none',
    icon: Keyboard,
  },
  {
    id: 'about',
    labelKey: 'settings.navAbout',
    hintKey: 'settings.hintAbout',
    scope: 'none',
    icon: Settings2,
  },
]

export function getSettingsSection(id: SettingsSectionId): SettingsSectionDef {
  return SETTINGS_SECTIONS.find((section) => section.id === id) ?? SETTINGS_SECTIONS[0]
}
