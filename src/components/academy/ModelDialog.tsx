import { useState } from 'react'
import { cn } from '@/lib/utils'
import { useAppDispatch } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { type AgentModel, type AgentProvider, type Billing } from '@/shared/types'
import { makeAgentModel } from '@/lib/agents'
import { useT } from '@/i18n'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Field, FormDialog } from './shared'

/** T3Code P0-3 — add / edit a model, including its context window. */
export function ModelDialog({
  model,
  providers,
  onClose,
}: {
  model: AgentModel | null
  providers: AgentProvider[]
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [providerId, setProviderId] = useState(model?.providerId ?? providers[0]?.id ?? '')
  const [providerModelId, setProviderModelId] = useState(model?.providerModelId ?? '')
  const [label, setLabel] = useState(model?.label ?? '')
  const [billing, setBilling] = useState<Billing>(model?.billing ?? 'free')
  const [contextWindow, setContextWindow] = useState(
    model?.contextWindow ? String(model.contextWindow) : '',
  )

  const trimmedContext = contextWindow.trim()
  const parsedContext = trimmedContext ? Number(trimmedContext) : undefined
  const contextValid =
    parsedContext === undefined || (Number.isFinite(parsedContext) && parsedContext > 0)

  const save = () => {
    if (!providerId || !providerModelId.trim() || !contextValid) return
    const trimmedId = providerModelId.trim()
    const fields = {
      providerId,
      providerModelId: trimmedId,
      // Same fallback as makeAgentModel: an in-place edit must not blank the label.
      label: label.trim() || trimmedId,
      billing,
      contextWindow: parsedContext,
    }
    if (model) {
      const nextId = `${providerId}/${fields.providerModelId}`
      if (nextId === model.id) {
        // An in-place edit keeps enabled / order / builtin and avoids detaching
        // agents that bind this model id.
        dispatch(entitiesActions.modelUpdated({ id: model.id, patch: fields }))
      } else {
        dispatch(entitiesActions.modelDeleted(model.id))
        dispatch(
          entitiesActions.modelCreated(
            makeAgentModel({
              ...fields,
              enabled: model.enabled,
              order: model.order,
              builtin: model.builtin,
            }),
          ),
        )
      }
    } else {
      dispatch(entitiesActions.modelCreated(makeAgentModel(fields)))
    }
    onClose()
  }

  return (
    <FormDialog
      title={t(model ? 'agents.models.edit' : 'agents.models.add')}
      onClose={onClose}
      onSave={save}
      canSave={Boolean(providerId && providerModelId.trim() && contextValid)}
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
      <div className="grid grid-cols-2 gap-2">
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
        <Field label={t('agents.form.contextWindow')} hint={t('agents.form.contextWindowHint')}>
          <Input
            value={contextWindow}
            onChange={(event) => setContextWindow(event.target.value.replace(/[^\d]/g, ''))}
            inputMode="numeric"
            placeholder="128000"
            spellCheck={false}
            className="h-7 font-mono text-[12px]"
          />
        </Field>
      </div>
    </FormDialog>
  )
}
