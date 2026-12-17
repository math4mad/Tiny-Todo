import {
  Activity,
  FileCode2,
  Bell,
  Bot,
  Sparkles,
  FolderKanban,
  HardDrive,
  Keyboard,
  Languages,
  Layers,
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

/** T3Code P0-4 — navigation grouping (presentation only, no storage effect). */
export type SettingsGroup = 'preferences' | 'agents' | 'data' | 'more'

export interface SettingsGroupDef {
  id: SettingsGroup
  labelKey: MessageKey
}

export const SETTINGS_GROUPS: SettingsGroupDef[] = [
  { id: 'preferences', labelKey: 'settings.groupPreferences' },
  { id: 'agents', labelKey: 'settings.groupAgents' },
  { id: 'data', labelKey: 'settings.groupData' },
  { id: 'more', labelKey: 'settings.groupMore' },
]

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
  | 'defaultModel'
  | 'assistant'
  | 'projects'
  | 'markdown'
  | 'shortcuts'
  | 'about'

export interface SettingsSectionDef {
  id: SettingsSectionId
  labelKey: MessageKey
  hintKey: MessageKey
  /** extra search terms (translated); never shown as a label */
  keywords?: MessageKey[]
  group: SettingsGroup
  scope: SettingScope
  icon: LucideIcon
}

/** 设置导航的单一事实源：新增分区只改这里和对应面板。 */
export const SETTINGS_SECTIONS: SettingsSectionDef[] = [
  {
    id: 'appearance',
    labelKey: 'settings.appearance',
    hintKey: 'settings.hintAppearance',
    keywords: ['settings.keywordsAppearance'],
    group: 'preferences',
    scope: 'device',
    icon: Palette,
  },
  {
    id: 'language',
    labelKey: 'settings.language',
    hintKey: 'settings.hintLanguage',
    keywords: ['settings.keywordsLanguage'],
    group: 'preferences',
    scope: 'device',
    icon: Languages,
  },
  {
    id: 'general',
    labelKey: 'settings.navGeneral',
    hintKey: 'settings.hintGeneral',
    keywords: ['settings.keywordsGeneral'],
    group: 'preferences',
    scope: 'device',
    icon: ListChecks,
  },
  {
    id: 'notifications',
    labelKey: 'settings.navNotifications',
    hintKey: 'settings.hintNotifications',
    keywords: ['settings.keywordsNotifications'],
    group: 'preferences',
    scope: 'device',
    icon: Bell,
  },
  {
    id: 'storage',
    labelKey: 'settings.navStorage',
    hintKey: 'settings.hintStorage',
    keywords: ['settings.keywordsStorage'],
    group: 'data',
    scope: 'mixed',
    icon: HardDrive,
  },
  {
    id: 'audit',
    labelKey: 'settings.navAudit',
    hintKey: 'settings.hintAudit',
    keywords: ['settings.keywordsAudit'],
    group: 'data',
    scope: 'host',
    icon: ScrollText,
  },
  {
    id: 'runtime',
    labelKey: 'settings.navRuntime',
    hintKey: 'settings.hintRuntime',
    keywords: ['settings.keywordsRuntime'],
    group: 'agents',
    scope: 'host',
    icon: Activity,
  },
  {
    id: 'sync',
    labelKey: 'settings.navSync',
    hintKey: 'settings.hintSync',
    keywords: ['settings.keywordsSync'],
    group: 'data',
    scope: 'device',
    icon: RefreshCw,
  },
  {
    id: 'agent',
    labelKey: 'settings.navAgent',
    hintKey: 'settings.hintAgent',
    keywords: ['settings.keywordsAgent'],
    group: 'agents',
    scope: 'host',
    icon: Bot,
  },
  {
    id: 'defaultModel',
    labelKey: 'settings.navDefaultModel',
    hintKey: 'settings.hintDefaultModel',
    keywords: ['settings.keywordsDefaultModel'],
    group: 'agents',
    scope: 'host',
    icon: Layers,
  },
  {
    id: 'assistant',
    labelKey: 'settings.navAssistant',
    hintKey: 'settings.hintAssistant',
    keywords: ['settings.keywordsAssistant'],
    group: 'agents',
    scope: 'host',
    icon: Sparkles,
  },
  {
    id: 'projects',
    labelKey: 'settings.navProjects',
    hintKey: 'settings.hintProjects',
    keywords: ['settings.keywordsProjects'],
    group: 'agents',
    scope: 'host',
    icon: FolderKanban,
  },
  {
    id: 'markdown',
    labelKey: 'settings.navMarkdown',
    hintKey: 'settings.hintMarkdown',
    keywords: ['settings.keywordsMarkdown'],
    group: 'preferences',
    scope: 'device',
    icon: FileCode2,
  },
  {
    id: 'shortcuts',
    labelKey: 'settings.navShortcuts',
    hintKey: 'settings.hintShortcuts',
    keywords: ['settings.keywordsShortcuts'],
    group: 'preferences',
    scope: 'none',
    icon: Keyboard,
  },
  {
    id: 'about',
    labelKey: 'settings.navAbout',
    hintKey: 'settings.hintAbout',
    keywords: ['settings.keywordsAbout'],
    group: 'more',
    scope: 'none',
    icon: Settings2,
  },
]

export interface ScopeExplainMessages {
  where: MessageKey
  sync: MessageKey
  source: MessageKey
}

/** Stage 61 — one explanation set per scope, shown by the clickable ScopeBadge. */
export const SCOPE_EXPLAIN_MESSAGES: Record<SettingScope, ScopeExplainMessages> = {
  device: {
    where: 'settings.scopeExplain.device.where',
    sync: 'settings.scopeExplain.device.sync',
    source: 'settings.scopeExplain.device.source',
  },
  sync: {
    where: 'settings.scopeExplain.sync.where',
    sync: 'settings.scopeExplain.sync.sync',
    source: 'settings.scopeExplain.sync.source',
  },
  host: {
    where: 'settings.scopeExplain.host.where',
    sync: 'settings.scopeExplain.host.sync',
    source: 'settings.scopeExplain.host.source',
  },
  mixed: {
    where: 'settings.scopeExplain.mixed.where',
    sync: 'settings.scopeExplain.mixed.sync',
    source: 'settings.scopeExplain.mixed.source',
  },
  none: {
    where: 'settings.scopeExplain.none.where',
    sync: 'settings.scopeExplain.none.sync',
    source: 'settings.scopeExplain.none.source',
  },
}

export function getSettingsSection(id: SettingsSectionId): SettingsSectionDef {
  return SETTINGS_SECTIONS.find((section) => section.id === id) ?? SETTINGS_SECTIONS[0]
}
