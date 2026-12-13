import { useState } from 'react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectAgentModelMap, selectAgentProviders, selectProviderRows } from '@/store/selectors'
import { type AgentModel, type Billing } from '@/shared/types'
import { makeAgentModel } from '@/lib/agents'
import { useT } from '@/i18n'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Field, FormDialog, RowActions, SectionAdd } from './shared'

export function ModelsPanel() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const rows = useAppSelector(selectProviderRows)
  const modelMap = useAppSelector(selectAgentModelMap)
  const providers = useAppSelector(selectAgentProviders)
  const [billing, setBilling] = useState<Billing | 'all'>('all')
  const [editing, setEditing] = useState<string | null>(null)
  const editingModel = editing && editing !== 'new' ? (modelMap.get(editing) ?? null) : null

  const visible = (models: AgentModel[]) =>
    models.filter((model) => billing === 'all' || model.billing === billing)

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <div className="flex h-7 items-center rounded-md border border-line bg-panel p-0.5">
          {(['all', 'free', 'paid'] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setBilling(option)}
              className={cn(
                'h-6 whitespace-nowrap rounded px-2 text-[11.5px] transition-colors',
                billing === option ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg',
              )}
            >
              {t(`agents.models.${option}`)}
            </button>
          ))}
        </div>
        <div className="ml-auto">
          <SectionAdd label={t('agents.models.add')} onClick={() => setEditing('new')} />
        </div>
      </div>

      {rows.map(({ provider, models }) => {
        const shown = visible(models)
        if (shown.length === 0) return null
        return (
          <section key={provider.id} className="space-y-1">
            <h3 className="px-1 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-muted/80">
              {provider.name}
            </h3>
            {shown.map((model) => (
              <div
                key={model.id}
                className={cn(
                  'group flex items-center gap-2 rounded-xl border border-line bg-panel/60 px-2.5 py-1.5',
                  !model.enabled && 'opacity-60',
                )}
              >
                <span
                  className={cn(
                    'size-[7px] shrink-0 rounded-full',
                    model.billing === 'free' ? 'bg-[#30d158]' : 'bg-[#ff9f0a]',
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px]">{model.label}</div>
                  <div className="truncate font-mono text-[10.5px] text-muted/80">{model.providerModelId}</div>
                </div>
                <span
                  className={cn(
                    'shrink-0 rounded-full border px-1.5 text-[10px] leading-[15px]',
                    model.billing === 'free'
                      ? 'border-[#30d158]/40 text-[#1f9d47] dark:text-[#4ade80]'
                      : 'border-[#ff9f0a]/40 text-[#b26a00] dark:text-[#ffb340]',
                  )}
                >
                  {t(model.billing === 'free' ? 'agents.free' : 'agents.paid')}
                </span>
                <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[10.5px] text-muted">
                  <input
                    type="checkbox"
                    checked={model.enabled}
                    onChange={(event) =>
                      dispatch(
                        entitiesActions.modelUpdated({
                          id: model.id,
                          patch: { enabled: event.target.checked },
                        }),
                      )
                    }
                    className="size-3 accent-[var(--accent)]"
                  />
                  {t('agents.models.enabled')}
                </label>
                <RowActions
                  onEdit={() => setEditing(model.id)}
                  onDelete={() => dispatch(entitiesActions.modelDeleted(model.id))}
                />
              </div>
            ))}
          </section>
        )
      })}

      {editing ? (
        <ModelDialog
          key={editing}
          model={editingModel}
          providers={providers}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  )
}

function ModelDialog({
  model,
  providers,
  onClose,
}: {
  model: AgentModel | null
  providers: ReturnType<typeof selectAgentProviders>
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [providerId, setProviderId] = useState(model?.providerId ?? providers[0]?.id ?? '')
  const [providerModelId, setProviderModelId] = useState(model?.providerModelId ?? '')
  const [label, setLabel] = useState(model?.label ?? '')
  const [billing, setBilling] = useState<Billing>(model?.billing ?? 'free')

  const save = () => {
    if (!providerId || !providerModelId.trim()) return
    if (model) {
      dispatch(
        entitiesActions.modelDeleted(model.id),
      )
      dispatch(
        entitiesActions.modelCreated(
          makeAgentModel({
            providerId,
            providerModelId: providerModelId.trim(),
            label: label.trim(),
            billing,
            enabled: model.enabled,
          }),
        ),
      )
    } else {
      dispatch(
        entitiesActions.modelCreated(
          makeAgentModel({ providerId, providerModelId: providerModelId.trim(), label: label.trim(), billing }),
        ),
      )
    }
    onClose()
  }

  return (
    <FormDialog
      title={t(model ? 'agents.models.edit' : 'agents.models.add')}
      onClose={onClose}
      onSave={save}
      canSave={Boolean(providerId && providerModelId.trim())}
    >
      <Field label={t('agents.form.provider')}>
        <Select value={providerId} onValueChange={setProviderId}>
          <SelectTrigger className="h-7 text-[12px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {providers.map((provider) => (
              <SelectItem key={provider.id} value={provider.id}>
                {provider.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label={t('agents.form.modelId')} hint={t('agents.form.modelIdHint')}>
        <Input
          value={providerModelId}
          onChange={(event) => setProviderModelId(event.target.value)}
          spellCheck={false}
          className="h-7 font-mono text-[12px]"
        />
      </Field>
      <Field label={t('agents.form.label')}>
        <Input value={label} onChange={(event) => setLabel(event.target.value)} className="h-7" />
      </Field>
      <Field label={t('agents.form.billing')} hint={t('agents.form.billingHint')}>
        <div className="flex gap-1">
          {(['free', 'paid'] as Billing[]).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setBilling(option)}
              className={cn(
                'h-7 flex-1 rounded-md border text-[11.5px] transition-colors',
                billing === option
                  ? 'border-accent/50 bg-accent-soft text-accent'
                  : 'border-line text-muted hover:text-fg',
              )}
            >
              {t(`agents.${option}`)}
            </button>
          ))}
        </div>
      </Field>
    </FormDialog>
  )
}
