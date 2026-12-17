import { useEffect, useState, type ReactNode } from 'react'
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
  ASSISTANT_HOTKEY_PRESETS,
  DEFAULT_ASSISTANT_HOTKEY,
  formatHotkey,
  normalizeHotkey,
} from '@/shared/hotkey'
import { shortcutOs } from '@/shared/shortcuts'
import {
  applyAssistantSettingsPatch,
  loadAssistantHotkeyStatus,
  loadAssistantSettings,
  saveAssistantSettings,
  type AssistantHotkeyStatus,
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

function Row({
  title,
  hint,
  children,
}: {
  title: string
  hint: string
  children?: ReactNode
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-line bg-hover/40 p-3">
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-medium">{title}</div>
        <div className="text-[10.5px] text-muted/80">{hint}</div>
      </div>
      {children}
    </div>
  )
}

/** P1-3 / P2 — machine-local settings for the global assistant. */
export function AssistantSettings() {
  const { t } = useT()
  const models = useAppSelector(selectAgentModels).filter((model) => !model.deletedAt && model.enabled)
  const [settings, setSettings] = useState<AssistantSettingsValue | null>(null)
  const [hotkeyDraft, setHotkeyDraft] = useState(DEFAULT_ASSISTANT_HOTKEY)
  const [hotkeyInvalid, setHotkeyInvalid] = useState(false)
  const [hotkeyStatus, setHotkeyStatus] = useState<AssistantHotkeyStatus | null>(null)
  const os = shortcutOs(typeof navigator !== 'undefined' ? navigator.platform : '')

  useEffect(() => {
    let live = true
    void Promise.all([loadAssistantSettings(), loadAssistantHotkeyStatus()]).then(([next, status]) => {
      if (!live) return
      setSettings(next)
      setHotkeyDraft(next.hotkey)
      setHotkeyStatus(status)
    })
    return () => {
      live = false
    }
  }, [])

  const update = (patch: AssistantSettingsPatch) => {
    setSettings((current) => (current ? applyAssistantSettingsPatch(current, patch) : current))
    void saveAssistantSettings(patch).then((next) => {
      setSettings(next)
      if ('hotkey' in patch || 'hotkeyEnabled' in patch || 'enabled' in patch) {
        void loadAssistantHotkeyStatus().then(setHotkeyStatus)
      }
    })
  }

  const commitHotkey = () => {
    const normalized = normalizeHotkey(hotkeyDraft)
    setHotkeyInvalid(!normalized)
    const next = normalized ?? DEFAULT_ASSISTANT_HOTKEY
    setHotkeyDraft(next)
    if (settings && next !== settings.hotkey) update({ hotkey: next })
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

  const hotkeyActive = Boolean(
    settings.enabled && settings.hotkeyEnabled && hotkeyStatus?.enabled && hotkeyStatus.registered,
  )
  const hotkeyConflict = Boolean(
    settings.enabled &&
      settings.hotkeyEnabled &&
      hotkeyStatus?.enabled &&
      !hotkeyStatus.registered &&
      hotkeyStatus.reason &&
      hotkeyStatus.reason !== 'disabled',
  )

  return (
    <SettingsSection
      titleKey="settings.assistantSection"
      hintKey="settings.assistantHint"
      scope="host"
    >
      <div className="space-y-2">
        <Row title={t('settings.assistantEnabled')} hint={t('settings.assistantEnabledHint')}>
          <Toggle
            checked={settings.enabled}
            onChange={(enabled) => update({ enabled })}
            label={t('settings.assistantEnabled')}
          />
        </Row>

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

        <Row title={t('settings.assistantAllowWrites')} hint={t('settings.assistantAllowWritesHint')}>
          <Toggle
            checked={settings.allowWrites}
            onChange={(allowWrites) => update({ allowWrites })}
            label={t('settings.assistantAllowWrites')}
          />
        </Row>

        <Row title={t('settings.assistantMaxSteps')} hint={t('settings.assistantMaxStepsHint')}>
          <input
            type="number"
            min={ASSISTANT_MAX_STEPS_MIN}
            max={ASSISTANT_MAX_STEPS_MAX}
            value={settings.maxSteps}
            onChange={(event) => update({ maxSteps: Number(event.target.value) })}
            className="h-7 w-16 rounded-md border border-line bg-panel px-2 text-right text-[12px] text-fg outline-none focus:border-accent/50"
          />
        </Row>

        <Row title={t('settings.assistantReadAloud')} hint={t('settings.assistantReadAloudHint')}>
          <Toggle
            checked={settings.readAloud}
            onChange={(readAloud) => update({ readAloud })}
            label={t('settings.assistantReadAloud')}
          />
        </Row>

        <Row
          title={t('settings.assistantHotkeyEnabled')}
          hint={t('settings.assistantHotkeyEnabledHint')}
        >
          <Toggle
            checked={settings.hotkeyEnabled}
            onChange={(hotkeyEnabled) => update({ hotkeyEnabled })}
            label={t('settings.assistantHotkeyEnabled')}
          />
        </Row>

        <div className="rounded-xl border border-line bg-hover/40 p-3">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-medium">{t('settings.assistantHotkey')}</div>
              <div className="text-[10.5px] text-muted/80">{t('settings.assistantHotkeyHint')}</div>
            </div>
            <span className="shrink-0 rounded-md bg-panel px-2 py-1 font-mono text-[11px] text-fg">
              {formatHotkey(settings.hotkey, os)}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <input
              value={hotkeyDraft}
              list="assistant-hotkey-presets"
              disabled={!settings.hotkeyEnabled}
              onChange={(event) => {
                setHotkeyDraft(event.target.value)
                setHotkeyInvalid(false)
              }}
              onBlur={commitHotkey}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
              aria-label={t('settings.assistantHotkey')}
              className="h-7 w-44 rounded-md border border-line bg-panel px-2 font-mono text-[11px] text-fg outline-none focus:border-accent/50 disabled:opacity-50"
            />
            <datalist id="assistant-hotkey-presets">
              {ASSISTANT_HOTKEY_PRESETS.map((preset) => (
                <option key={preset} value={preset} />
              ))}
            </datalist>
            <button
              type="button"
              disabled={settings.hotkey === DEFAULT_ASSISTANT_HOTKEY}
              onClick={() => {
                setHotkeyDraft(DEFAULT_ASSISTANT_HOTKEY)
                setHotkeyInvalid(false)
                update({ hotkey: DEFAULT_ASSISTANT_HOTKEY })
              }}
              className="rounded-md bg-hover px-2 py-[4px] text-[10.5px] text-soft transition-colors hover:bg-active hover:text-fg disabled:opacity-40"
            >
              {t('settings.assistantHotkeyDefault')}
            </button>
          </div>
          <p className="mt-1.5 text-[10px] text-muted/80">
            {hotkeyInvalid
              ? t('settings.assistantHotkeyInvalid')
              : !settings.enabled || !settings.hotkeyEnabled
                ? t('settings.assistantHotkeyOff')
                : hotkeyActive
                  ? t('settings.assistantHotkeyActive')
                  : hotkeyConflict
                    ? t('settings.assistantHotkeyConflict')
                    : t('settings.assistantHotkeyOff')}
          </p>
        </div>

        <Row title={t('settings.assistantProactive')} hint={t('settings.assistantProactiveHint')}>
          <Toggle
            checked={settings.proactive}
            onChange={(proactive) => update({ proactive })}
            label={t('settings.assistantProactive')}
          />
        </Row>
        <p className="px-1 text-[10px] text-muted/80">
          {settings.proactive
            ? t('settings.assistantProactiveOn')
            : t('settings.assistantProactiveOff')}
        </p>
      </div>
    </SettingsSection>
  )
}
