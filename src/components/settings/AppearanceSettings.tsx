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
  type AccentIntensity,
  type ContrastMode,
  type LanguageMode,
  type MotionMode,
  type PaletteId,
  type TextSize,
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
            aria-pressed={active}
            className={cn(
              'group flex items-center gap-2 rounded-lg border p-1.5 text-left transition-colors',
              active ? 'border-accent/60 bg-accent-soft' : 'border-line hover:bg-hover',
            )}
          >
            {/* Stage 61 — paired preview: light on the left, dark on the right. */}
            <span className="flex h-9 w-14 shrink-0 overflow-hidden rounded-md border border-line">
              {(['light', 'dark'] as const).map((tone) => (
                <span
                  key={tone}
                  className="flex flex-1 flex-col items-center justify-center gap-0.5"
                  style={{ background: preview[tone].bg }}
                  aria-hidden
                >
                  <span
                    className="text-caption font-semibold leading-none"
                    style={{ color: preview[tone].fg }}
                  >
                    Aa
                  </span>
                  <span
                    className="size-2 rounded-full"
                    style={{ background: preview[tone].accent }}
                  />
                </span>
              ))}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-meta font-medium">{t(preview.labelKey)}</span>
              <span className="block text-caption text-muted">
                {t('settings.paletteLightDark')}
              </span>
            </span>
            {active ? (
              <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-accent text-accent-fg">
                <Check className="size-2.5" />
              </span>
            ) : (
              <span className="size-4 shrink-0 rounded-full border border-line" aria-hidden />
            )}
          </button>
        )
      })}
    </div>
  )
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="flex rounded-xl bg-hover p-1 dark:bg-black/25">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-ui font-medium transition-colors',
            value === option.value ? 'bg-panel text-fg shadow-sm' : 'text-muted hover:text-fg',
          )}
        >
          {option.label}
        </button>
      ))}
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
    <div className="flex rounded-xl bg-hover p-1 dark:bg-black/25">
      {options.map((option) => {
        const Icon = option.icon
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            className={cn(
              'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-ui font-medium transition-colors',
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
    <div className="flex rounded-xl bg-hover p-1 dark:bg-black/25">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={cn(
            'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-ui font-medium transition-colors',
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
  const { t } = useT()
  const theme = useAppSelector((state) => state.ui.theme)
  const palette = useAppSelector((state) => state.ui.palette)
  const motion = useAppSelector((state) => state.ui.motion)
  const accentIntensity = useAppSelector((state) => state.ui.accentIntensity)
  const textSize = useAppSelector((state) => state.ui.textSize)
  const contrast = useAppSelector((state) => state.ui.contrast)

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

      <SettingsSection
        titleKey="settings.textSize"
        hintKey="settings.textSizeHint"
        scope="device"
      >
        <Segmented<TextSize>
          value={textSize}
          onChange={(value) => dispatch(uiActions.setTextSize(value))}
          options={[
            { value: 'default', label: t('settings.textSizeDefault') },
            { value: 'large', label: t('settings.textSizeLarge') },
            { value: 'xlarge', label: t('settings.textSizeXLarge') },
          ]}
        />
      </SettingsSection>

      <SettingsSection
        titleKey="settings.contrast"
        hintKey="settings.contrastHint"
        scope="device"
      >
        <Segmented<ContrastMode>
          value={contrast}
          onChange={(value) => dispatch(uiActions.setContrast(value))}
          options={[
            { value: 'standard', label: t('settings.contrastStandard') },
            { value: 'high', label: t('settings.contrastHigh') },
          ]}
        />
      </SettingsSection>

      <SettingsSection
        titleKey="settings.motion"
        hintKey="settings.motionHint"
        scope="device"
      >
        <Segmented<MotionMode>
          value={motion}
          onChange={(value) => dispatch(uiActions.setMotion(value))}
          options={[
            { value: 'full', label: t('settings.motionFull') },
            { value: 'reduced', label: t('settings.motionReduced') },
          ]}
        />
      </SettingsSection>

      <SettingsSection
        titleKey="settings.accentIntensity"
        hintKey="settings.accentIntensityHint"
        scope="device"
      >
        <Segmented<AccentIntensity>
          value={accentIntensity}
          onChange={(value) => dispatch(uiActions.setAccentIntensity(value))}
          options={[
            { value: 'soft', label: t('settings.accentSoft') },
            { value: 'standard', label: t('settings.accentStandard') },
            { value: 'strong', label: t('settings.accentStrong') },
          ]}
        />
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
