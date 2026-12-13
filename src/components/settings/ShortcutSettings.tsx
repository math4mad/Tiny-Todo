import { useT } from '@/i18n'
import {
  SHORTCUTS,
  shortcutOs,
  formatShortcut,
  type ShortcutGroup,
} from '@/shared/shortcuts'
import { SettingsSection } from './shared'

const GROUPS: ShortcutGroup[] = ['global', 'task']

/**
 * P1-7 — 快捷键清单，只读。
 *
 * 表不是手抄的：`SHORTCUTS` 同时被 `App.tsx` 的全局按键处理与这里使用，
 * 所以“文档”与“行为”不可能各说一套——改了绑定，这里自动跟着变。
 * 不做自定义：覆盖系统级组合键容易和 macOS / 输入法打架，而且现在的
 * 绑定本来就贴着平台直觉（⌘K、⌘N、⌘,）。
 */
export function ShortcutSettings() {
  const { t } = useT()
  const os = shortcutOs(typeof navigator === 'undefined' ? undefined : navigator.platform)

  return (
    <SettingsSection titleKey="settings.shortcuts" hintKey="settings.hintShortcuts" scope="none">
      <div className="space-y-3">
        {GROUPS.map((group) => {
          const rows = SHORTCUTS.filter((def) => def.group === group)
          if (rows.length === 0) return null
          return (
            <div key={group} className="space-y-1">
              <div className="px-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted/70">
                {t(`settings.shortcutGroup.${group}` as const)}
              </div>
              <div className="overflow-hidden rounded-lg border border-line">
                {rows.map((def, index) => (
                  <div
                    key={def.id}
                    className={
                      index === 0
                        ? 'flex items-center gap-3 bg-hover/30 px-2.5 py-2'
                        : 'flex items-center gap-3 border-t border-line/70 bg-hover/30 px-2.5 py-2'
                    }
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-medium">{t(`shortcut.${def.id}` as const)}</div>
                      <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">
                        {t(`shortcut.${def.id}Hint` as const)}
                      </p>
                    </div>
                    <kbd className="shrink-0 rounded border border-line bg-panel px-1.5 py-[1px] font-mono text-[10.5px] text-soft">
                      {formatShortcut(def, os)}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
        <p className="px-0.5 text-[10px] leading-relaxed text-muted/70">
          {t('settings.shortcutsPaletteHint')}
        </p>
      </div>
    </SettingsSection>
  )
}
