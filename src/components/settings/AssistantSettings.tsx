import { useEffect, useState } from 'react'
import { useAppSelector } from '@/store/hooks'
import { selectAgentModels } from '@/store/selectors'
import { useT } from '@/i18n'
import {
  ASSISTANT_MAX_STEPS_MAX,
  ASSISTANT_MAX_STEPS_MIN,
  type AssistantSettings as AssistantSettingsValue,
  type AssistantSettingsPatch,
} from '@/shared/assistantSettings'
import {
  applyAssistantSettingsPatch,
  loadAssistantSettings,
  saveAssistantSettings,
} from '@/lib/assistantSettings'
import { ModelPicker } from '../modelPicker/ModelPicker'
import { SettingsSection } from './shared'

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={
        checked
          ? 'relative h-5 w-9 shrink-0 rounded-full bg-accent transition-colors'
          : 'relative h-5 w-9 shrink-0 rounded-full bg-line transition-colors'
      }
    >
      <span
        className={
          checked
            ? 'absolute right-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform'
            : 'absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform'
        }
      />
    </button>
  )
}

/** P1-3 — machine-local settings for the global assistant. */
export function AssistantSettings() {
  const { t } = useT()
  const models = useAppSelector(selectAgentModels).filter((model) => !model.deletedAt && model.enabled)
  const [settings, setSettings] = useState<AssistantSettingsValue | null>(null)

  useEffect(() => {
    let live = true
    void loadAssistantSettings().then((next) => {
      if (live) setSettings(next)
    })
    return () => {
      live = false
    }
  }, [])

  const update = (patch: AssistantSettingsPatch) => {
    setSettings((current) => (current ? applyAssistantSettingsPatch(current, patch) : current))
    void saveAssistantSettings(patch).then((next) => setSettings(next))
  }

  if (!settings) {
    return (
      <SettingsSection
        titleKey="settings.assistantSection"
        hintKey="settings.assistantHint"
        scope="host"
      >
        <p className="text-[11px] text-muted">{t('assistant.thinking')}</p>
      </SettingsSection>
    )
  }

  return (
    <SettingsSection
      titleKey="settings.assistantSection"
      hintKey="settings.assistantHint"
      scope="host"
    >
      <div className="space-y-2">
        <div className="flex items-start gap-3 rounded-xl border border-line bg-hover/40 p-3">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium">{t('settings.assistantEnabled')}</div>
            <div className="text-[10.5px] text-muted/80">
              {t('settings.assistantEnabledHint')}
            </div>
          </div>
          <Toggle
            checked={settings.enabled}
            onChange={(enabled) => update({ enabled })}
            label={t('settings.assistantEnabled')}
          />
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-line bg-hover/40 p-3">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium">{t('settings.assistantModel')}</div>
            <div className="text-[10.5px] text-muted/80">{t('settings.assistantModelHint')}</div>
          </div>
          <div className="w-[min(100%,220px)] shrink-0">
            <ModelPicker
              models={models}
              value={settings.modelId}
              onChange={(modelId) => update({ modelId })}
              allowDefault
              defaultLabel={t('settings.assistantAuto')}
              triggerClassName="h-7 w-full text-[12px]"
            />
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-xl border border-line bg-hover/40 p-3">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium">{t('settings.assistantAllowWrites')}</div>
            <div className="text-[10.5px] text-muted/80">
              {t('settings.assistantAllowWritesHint')}
            </div>
          </div>
          <Toggle
            checked={settings.allowWrites}
            onChange={(allowWrites) => update({ allowWrites })}
            label={t('settings.assistantAllowWrites')}
          />
        </div>

        <div className="flex items-start gap-3 rounded-xl border border-line bg-hover/40 p-3">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium">{t('settings.assistantMaxSteps')}</div>
            <div className="text-[10.5px] text-muted/80">
              {t('settings.assistantMaxStepsHint')}
            </div>
          </div>
          <input
            type="number"
            min={ASSISTANT_MAX_STEPS_MIN}
            max={ASSISTANT_MAX_STEPS_MAX}
            value={settings.maxSteps}
            onChange={(event) => update({ maxSteps: Number(event.target.value) })}
            className="h-7 w-16 rounded-md border border-line bg-panel px-2 text-right text-[12px] text-fg outline-none focus:border-accent/50"
          />
        </div>

        <div className="flex items-start gap-3 rounded-xl border border-line bg-hover/40 p-3">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium">{t('settings.assistantReadAloud')}</div>
            <div className="text-[10.5px] text-muted/80">
              {t('settings.assistantReadAloudHint')}
            </div>
          </div>
          <Toggle
            checked={settings.readAloud}
            onChange={(readAloud) => update({ readAloud })}
            label={t('settings.assistantReadAloud')}
          />
        </div>
      </div>
    </SettingsSection>
  )
}
