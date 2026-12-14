/**
 * Markdown flavor (Nib-6): the preset switch and the per-construct toggles.
 *
 * This is the UI for `lib/markdown/features.ts`; nothing here touches the
 * memo's stored markdown, so turning a feature off only changes how it draws.
 */
import { cn } from '@/lib/utils'
import { useT, type MessageKey } from '@/i18n'
import {
  FEATURE_KEYS,
  PRESETS,
  setFeature,
  setPreset,
  useMarkdownSettings,
  type FeatureName,
} from '@/lib/markdown/features'
import { SettingsSection } from './shared'

const PRESET_OPTIONS = [
  { id: 'github' as const, labelKey: 'settings.markdownPresetGithub' as const },
  { id: 'commonmark' as const, labelKey: 'settings.markdownPresetCommonMark' as const },
]

export function MarkdownSettings() {
  const { t } = useT()
  const { preset, features } = useMarkdownSettings()

  return (
    <div className="space-y-5">
      <SettingsSection
        titleKey="settings.markdownFlavor"
        hintKey="settings.markdownFlavorHint"
        scope="device"
      >
        <div className="flex flex-wrap gap-1">
          {PRESET_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setPreset(option.id)}
              aria-pressed={preset === option.id}
              className={cn(
                'h-7 rounded-md border px-2.5 text-[11.5px] transition-colors',
                preset === option.id
                  ? 'border-accent/40 bg-accent-soft font-medium text-accent'
                  : 'border-line text-soft hover:bg-hover',
              )}
            >
              {t(option.labelKey)}
            </button>
          ))}
          <span className="ml-1 self-center text-[10.5px] text-muted">
            {t(
              preset === 'custom'
                ? 'settings.markdownPresetCustom'
                : preset === 'github'
                  ? 'settings.markdownPresetGithubHint'
                  : 'settings.markdownPresetCommonMarkHint',
            )}
          </span>
        </div>
      </SettingsSection>

      <SettingsSection titleKey="settings.markdownFeatures" scope="device">
        <div className="divide-y divide-line rounded-lg border border-line">
          {FEATURE_KEYS.map((name) => (
            <label
              key={name}
              className="flex cursor-pointer items-center justify-between gap-3 px-2.5 py-2"
            >
              <span className="min-w-0">
                <span className="block text-[12px]">{t(`settings.markdown.${name}` as MessageKey)}</span>
                <span className="block text-[10.5px] text-muted">
                  {t(`settings.markdown.${name}Hint` as MessageKey)}
                </span>
              </span>
              <input
                type="checkbox"
                checked={features[name as FeatureName]}
                onChange={(event) => setFeature(name as FeatureName, event.target.checked)}
                className="size-3.5 shrink-0 accent-[var(--accent)]"
              />
            </label>
          ))}
        </div>
      </SettingsSection>

      <SettingsSection titleKey="settings.markdownDocs" hintKey="settings.markdownDocsHint" scope="none">
        <p className="rounded-lg border border-line bg-panel/40 px-2.5 py-2 text-[11px] leading-relaxed text-soft">
          {t('settings.markdownDocsBody', {
            normalization: t('settings.markdownNormalization'),
            lossy: t('settings.markdownLossy'),
            unsupported: t('settings.markdownUnsupported'),
          })}
        </p>
        <p className="text-[10.5px] text-muted">{t('settings.markdownDocsPath')}</p>
      </SettingsSection>
    </div>
  )
}

export const MARKDOWN_FEATURE_DEFAULTS = PRESETS.github
