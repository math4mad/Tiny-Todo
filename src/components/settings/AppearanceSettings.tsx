import {
  Check,
  Laptop,
  Moon,
  Sun,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import {
  PALETTES,
  uiActions,
  type LanguageMode,
  type PaletteId,
  type ThemeMode,
} from '@/store/uiSlice'
import { PALETTE_PREVIEW } from '@/lib/palettes'
import { useT } from '@/i18n'
import { SettingsSection } from './shared'

function PalettePicker({
  value,
  onChange,
}: {
  value: PaletteId
  onChange: (value: PaletteId) => void
}) {
  const { t } = useT()
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {PALETTES.map((id) => {
        const preview = PALETTE_PREVIEW[id]
        const active = value === id
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            className={cn(
              'group flex items-center gap-2 rounded-lg border p-1.5 text-left transition-colors',
              active ? 'border-accent/60 bg-accent-soft' : 'border-line hover:bg-hover',
            )}
          >
            <span className="flex h-7 w-9 shrink-0 overflow-hidden rounded-[5px] border border-line">
              <span className="flex-1" style={{ background: preview.light.bg }} aria-hidden>
                <span
                  className="m-auto mt-1.5 block size-1.5 rounded-full"
                  style={{ background: preview.light.accent }}
                />
              </span>
              <span className="flex-1" style={{ background: preview.dark.bg }} aria-hidden>
                <span
                  className="m-auto mt-1.5 block size-1.5 rounded-full"
                  style={{ background: preview.dark.accent }}
                />
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-medium">{t(preview.labelKey)}</span>
            </span>
            {active ? <Check className="size-3.5 shrink-0 text-accent" /> : null}
          </button>
        )
      })}
    </div>
  )
}

function ThemeSegment({
  value,
  onChange,
}: {
  value: ThemeMode
  onChange: (value: ThemeMode) => void
}) {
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
              'flex flex-1 items-center justify-center gap-1.5 rounded-[7px] px-2 py-1 text-[11.5px] font-medium transition-colors',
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
            'flex flex-1 items-center justify-center gap-1.5 rounded-[7px] px-2 py-1 text-[11.5px] font-medium transition-colors',
            value === option.value ? 'bg-panel text-fg shadow-sm' : 'text-muted hover:text-fg',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function AppearanceSettings() {
  const dispatch = useAppDispatch()
  const theme = useAppSelector((state) => state.ui.theme)
  const palette = useAppSelector((state) => state.ui.palette)

  return (
    <div className="space-y-5">
      <SettingsSection
        titleKey="settings.appearance"
        hintKey="settings.hintAppearance"
        scope="device"
      >
        <ThemeSegment value={theme} onChange={(value) => dispatch(uiActions.setTheme(value))} />
      </SettingsSection>

      <SettingsSection
        titleKey="settings.palette"
        hintKey="settings.paletteHint"
        scope="device"
      >
        <PalettePicker value={palette} onChange={(value) => dispatch(uiActions.setPalette(value))} />
      </SettingsSection>
    </div>
  )
}

export function LanguageSettings() {
  const dispatch = useAppDispatch()
  const language = useAppSelector((state) => state.ui.language)

  return (
    <SettingsSection
      titleKey="settings.language"
      hintKey="settings.hintLanguage"
      scope="device"
    >
      <LanguageSegment
        value={language}
        onChange={(value) => dispatch(uiActions.setLanguage(value))}
      />
    </SettingsSection>
  )
}
