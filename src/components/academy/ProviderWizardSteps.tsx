import { Check, ChevronRight, Loader2, TriangleAlert, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PROVIDER_ACCENTS, providerVisual } from '@/lib/providerVisual'
import {
  defaultKeyEnv,
  PROVIDER_PRESETS,
  type ProviderForm,
  type ProviderPreset,
} from '@/lib/providerWizard'
import { useT, type MessageKey } from '@/i18n'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Field, Toggle } from './shared'
import type { ModelsOutcome, ProbeModel, ProbeOutcome } from './useProviderProbe'

export type WizardStep = 'preset' | 'config' | 'connect'

export function WizardSteps({ step, editing }: { step: WizardStep; editing: boolean }) {
  const { t } = useT()
  const items: { id: WizardStep; label: MessageKey }[] = editing
    ? [
        { id: 'config', label: 'agents.wizard.configure' },
        { id: 'connect', label: 'agents.wizard.connect' },
      ]
    : [
        { id: 'preset', label: 'agents.wizard.preset' },
        { id: 'config', label: 'agents.wizard.configure' },
        { id: 'connect', label: 'agents.wizard.connect' },
      ]
  const current = items.findIndex((item) => item.id === step)
  return (
    <ol className="flex items-center gap-1.5 text-[10.5px]">
      {items.map((item, index) => (
        <li key={item.id} className="flex items-center gap-1.5">
          <span
            className={cn(
              'flex size-4 items-center justify-center rounded-full border text-[9px] font-semibold tabular-nums',
              index === current
                ? 'border-accent bg-accent text-accent-fg'
                : index < current
                  ? 'border-accent/40 bg-accent-soft text-accent'
                  : 'border-line text-muted/70',
            )}
          >
            {index < current ? <Check className="size-2.5" /> : index + 1}
          </span>
          <span className={index === current ? 'font-medium text-fg' : 'text-muted'}>
            {t(item.label)}
          </span>
          {index < items.length - 1 ? <ChevronRight className="size-2.5 text-muted/40" /> : null}
        </li>
      ))}
    </ol>
  )
}

export function PresetStep({ onPick }: { onPick: (preset: ProviderPreset) => void }) {
  const { t } = useT()
  return (
    <div className="space-y-2">
      <p className="text-[11px] leading-relaxed text-muted">{t('agents.wizard.presetHint')}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {PROVIDER_PRESETS.map((preset) => {
          const label = preset.custom ? t('agents.wizard.custom') : preset.label
          const visual = providerVisual({ id: preset.id, name: label, accentColor: preset.accentColor })
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onPick(preset)}
              className="flex items-center gap-2 rounded-xl border border-line bg-panel/60 px-2.5 py-2 text-left transition-colors hover:border-accent/40 hover:bg-accent-soft/40"
            >
              <span
                aria-hidden
                className="flex size-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-semibold text-white"
                style={{ backgroundColor: visual.color }}
              >
                {visual.initial}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-medium">{label}</span>
                <span className="block truncate font-mono text-[10px] text-muted/70">
                  {preset.baseURL}
                </span>
              </span>
              <ChevronRight className="size-3 shrink-0 text-muted/50" />
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function ConfigStep({
  form,
  onChange,
}: {
  form: ProviderForm
  onChange: (patch: Partial<ProviderForm>) => void
}) {
  const { t } = useT()
  const visual = providerVisual({
    id: 'preview',
    name: form.displayName.trim() || form.name.trim() || 'P',
    accentColor: form.accentColor,
  })
  const env = form.apiKeyEnv.trim() || defaultKeyEnv(form.name.trim() || 'provider')
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('agents.form.name')}>
          <Input
            autoFocus
            value={form.name}
            onChange={(event) => onChange({ name: event.target.value })}
            className="h-7"
          />
        </Field>
        <Field label={t('agents.form.displayName')} hint={t('agents.form.displayNameHint')}>
          <Input
            value={form.displayName}
            onChange={(event) => onChange({ displayName: event.target.value })}
            placeholder={t('agents.form.displayNamePlaceholder')}
            className="h-7"
          />
        </Field>
      </div>
      <Field label={t('agents.form.baseUrl')}>
        <Input
          value={form.baseURL}
          onChange={(event) => onChange({ baseURL: event.target.value })}
          spellCheck={false}
          className="h-7 font-mono text-[12px]"
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('agents.form.keyEnv')} hint={t('agents.form.keyEnvHint')}>
          <Input
            value={form.apiKeyEnv}
            onChange={(event) => onChange({ apiKeyEnv: event.target.value })}
            placeholder={defaultKeyEnv(form.name.trim() || 'provider')}
            spellCheck={false}
            className="h-7 font-mono text-[12px]"
          />
        </Field>
        <div className="flex flex-col justify-end gap-1.5 pb-0.5">
          <span className="text-[11px] font-medium text-muted">{t('agents.form.keyRequired')}</span>
          <Toggle
            checked={form.apiKeyRequired}
            onChange={(value) => onChange({ apiKeyRequired: value })}
            label={t('agents.form.keyRequiredHint')}
          />
        </div>
      </div>
      <div>
        <span className="mb-1 block text-[11px] font-medium text-muted">{t('agents.form.accent')}</span>
        <div className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="flex size-6 items-center justify-center rounded-lg text-[10px] font-semibold text-white"
            style={{ backgroundColor: visual.color }}
          >
            {visual.initial}
          </span>
          <button
            type="button"
            title={t('agents.form.accentAuto')}
            aria-label={t('agents.form.accentAuto')}
            aria-pressed={!form.accentColor}
            onClick={() => onChange({ accentColor: '' })}
            className={cn(
              'grid size-5 place-items-center rounded-full border text-[8px] font-medium text-muted transition-colors',
              !form.accentColor ? 'border-accent ring-2 ring-accent/25' : 'border-line hover:border-line-strong',
            )}
          >
            A
          </button>
          {PROVIDER_ACCENTS.map((color) => (
            <button
              key={color}
              type="button"
              title={color}
              aria-label={color}
              aria-pressed={form.accentColor.toLowerCase() === color}
              onClick={() => onChange({ accentColor: color })}
              className={cn(
                'size-5 rounded-full border transition-transform',
                form.accentColor.toLowerCase() === color
                  ? 'border-accent ring-2 ring-accent/25'
                  : 'border-transparent hover:scale-110',
              )}
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
      </div>
      <p className="rounded-lg border border-line bg-hover/40 px-2.5 py-1.5 text-[10.5px] leading-relaxed text-muted">
        {t('agents.wizard.multiHint')} · {t('agents.wizard.envPreview', { env })}
      </p>
    </div>
  )
}

export interface ConnectStepProps {
  form: ProviderForm
  testModelId: string
  onTestModelChange: (value: string) => void
  onTest: () => void
  test: ProbeOutcome
  models: ProbeModel[] | null
  modelsState: ModelsOutcome
  selected: Set<string>
  onToggleModel: (id: string) => void
  existingModelIds: Set<string>
  providerId: string
  env: string
}

export function ConnectStep({
  form,
  testModelId,
  onTestModelChange,
  onTest,
  test,
  models,
  modelsState,
  selected,
  onToggleModel,
  existingModelIds,
  providerId,
  env,
}: ConnectStepProps) {
  const { t } = useT()
  const errorText = (code: string | null | undefined) => {
    const known =
      code === 'MISSING_API_KEY' || code === 'PROVIDER_UNAVAILABLE' || code === 'MODEL_CALL_FAILED'
        ? code
        : 'MODEL_CALL_FAILED'
    return t(`agents.wizard.err.${known}` as MessageKey, { env })
  }
  const busy = test.status === 'testing'
  return (
    <div className="space-y-2.5">
      <div className="space-y-1 rounded-lg border border-line bg-hover/40 px-2.5 py-2 font-mono text-[10.5px] text-muted">
        <div className="truncate" title={form.baseURL}>
          {form.baseURL}
        </div>
        <div className="truncate">{env}</div>
      </div>

      <div className="space-y-1">
        <span className="block text-[11px] font-medium text-muted">
          {t('agents.wizard.testModel')}
        </span>
        <div className="flex gap-1.5">
          <Input
            value={testModelId}
            onChange={(event) => onTestModelChange(event.target.value)}
            spellCheck={false}
            disabled={busy}
            placeholder="deepseek-chat"
            aria-label={t('agents.wizard.testModel')}
            className="h-7 flex-1 font-mono text-[12px]"
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={onTest}
            disabled={busy || !testModelId.trim()}
            className="shrink-0"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
            {busy ? t('agents.wizard.testing') : t('agents.wizard.test')}
          </Button>
        </div>
        <span className="block text-[10.5px] leading-relaxed text-muted/70">
          {t('agents.wizard.testModelHint')}
        </span>
      </div>

      {test.status === 'ok' ? (
        <p className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[#30d158]/12 px-2.5 py-1.5 text-[11px] text-[#1f9d47] dark:text-[#4ade80]">
          <Check className="size-3.5 shrink-0" />
          {t('agents.wizard.testOk', { ms: test.ms ?? 0, text: test.text || 'ok' })}
        </p>
      ) : null}
      {test.status === 'fail' ? (
        <div className="rounded-lg border border-danger/25 bg-danger/8 px-2.5 py-1.5 text-[11px] leading-relaxed text-danger">
          <p className="flex items-start gap-1.5">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>{errorText(test.errorCode)}</span>
          </p>
          {test.detail ? (
            <p className="mt-0.5 truncate pl-5 text-[10px] text-danger/75" title={test.detail}>
              {test.detail}
            </p>
          ) : null}
        </div>
      ) : null}

      {modelsState.status === 'loading' ? (
        <p className="flex items-center gap-1.5 text-[11px] text-muted">
          <Loader2 className="size-3.5 animate-spin" />
          {t('agents.wizard.fetchingModels')}
        </p>
      ) : null}
      {modelsState.status === 'fail' ? (
        <div className="rounded-lg border border-warning/30 bg-warning/8 px-2.5 py-1.5 text-[11px] leading-relaxed text-warning">
          <p className="flex items-start gap-1.5">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>{errorText(modelsState.errorCode)}</span>
          </p>
          {modelsState.detail ? (
            <p className="mt-0.5 truncate pl-5 text-[10px] text-warning/80" title={modelsState.detail}>
              {modelsState.detail}
            </p>
          ) : null}
        </div>
      ) : null}
      {models && models.length > 0 ? (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10.5px] text-muted">
            <span>{t('agents.wizard.modelsFound', { n: models.length })}</span>
            <span>{t('agents.wizard.selectedCount', { n: selected.size })}</span>
          </div>
          <div className="max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-line p-1">
            {models.map((model) => {
              const modelId = `${providerId}/${model.id}`
              const exists = existingModelIds.has(modelId)
              const checked = selected.has(model.id)
              return (
                <label
                  key={model.id}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-[11px] transition-colors hover:bg-hover',
                    exists && 'cursor-default opacity-55',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={exists || checked}
                    disabled={exists}
                    onChange={() => onToggleModel(model.id)}
                    className="size-3 accent-[var(--accent)]"
                  />
                  <span className="min-w-0 flex-1 truncate font-mono text-[10.5px]">{model.id}</span>
                  {model.owned_by ? (
                    <span className="shrink-0 truncate text-[10px] text-muted/70">{model.owned_by}</span>
                  ) : null}
                  {exists ? (
                    <span className="shrink-0 rounded-full bg-hover px-1.5 text-[9.5px] text-muted">
                      {t('agents.wizard.inLibrary')}
                    </span>
                  ) : null}
                </label>
              )
            })}
          </div>
        </div>
      ) : models && models.length === 0 && modelsState.status === 'ok' ? (
        <p className="text-[10.5px] text-muted">{t('agents.wizard.noModels')}</p>
      ) : null}
      <p className="text-[10.5px] leading-relaxed text-muted/80">{t('agents.wizard.keyHint')}</p>
    </div>
  )
}
