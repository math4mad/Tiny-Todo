import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectAgentModels, selectAgentProviders } from '@/store/selectors'
import { makeAgentModel, makeAgentProvider } from '@/lib/agents'
import {
  formFromPreset,
  formFromProvider,
  isFormValid,
  providerFromForm,
  type ProviderForm,
  type ProviderPreset,
} from '@/lib/providerWizard'
import type { AgentProvider } from '@/shared/types'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Dialog, DialogContent } from '../ui/dialog'
import { useProviderProbe } from './useProviderProbe'
import {
  ConfigStep,
  ConnectStep,
  PresetStep,
  WizardSteps,
  type WizardStep,
} from './ProviderWizardSteps'

/**
 * Stage 61 — 3-step provider wizard: preset → endpoint + identity → test &
 * import models. Keys are not entered or stored here: the backend resolves
 * them from the keychain / `.env` by variable name while testing.
 */
export function ProviderWizard({
  provider,
  onClose,
}: {
  provider: AgentProvider | null
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const providers = useAppSelector(selectAgentProviders)
  const allModels = useAppSelector(selectAgentModels)
  const probe = useProviderProbe()
  const editing = Boolean(provider)
  const existingModels = provider
    ? allModels.filter((model) => model.providerId === provider.id)
    : []
  const existingModelIds = new Set(existingModels.map((model) => model.id))

  const [step, setStep] = useState<WizardStep>(provider ? 'config' : 'preset')
  const [form, setForm] = useState<ProviderForm>(() => formFromProvider(provider))
  const [testModelId, setTestModelId] = useState(() => existingModels[0]?.providerModelId ?? '')
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const draft = providerFromForm(
    form,
    provider,
    providers.map((item) => item.id),
  )
  const valid = isFormValid(form)

  const patchForm = (patch: Partial<ProviderForm>) => {
    setForm((current) => ({ ...current, ...patch }))
  }

  const pickPreset = (preset: ProviderPreset) => {
    setForm(formFromPreset(preset))
    setTestModelId(preset.sampleModel)
    probe.reset()
    setSelected(new Set())
    setStep('config')
  }

  const goConnect = () => {
    if (!valid) return
    probe.reset()
    setSelected(new Set())
    setStep('connect')
  }

  const runTest = () => {
    const modelId = testModelId.trim()
    if (!modelId || !valid) return
    void (async () => {
      const found = await probe.run(draft, modelId)
      if (!found) return
      const existing = new Set(existingModels.map((model) => model.id))
      setSelected(
        new Set(
          found
            .map((model) => model.id)
            .filter((id) => !existing.has(`${draft.id}/${id}`)),
        ),
      )
    })()
  }

  const save = (importModels: boolean) => {
    if (!valid) return
    if (provider) {
      dispatch(
        entitiesActions.providerUpdated({
          id: provider.id,
          patch: {
            name: draft.name,
            displayName: draft.displayName,
            accentColor: draft.accentColor,
            baseURL: draft.baseURL,
            apiKeyEnv: draft.apiKeyEnv,
            apiKeyRequired: draft.apiKeyRequired,
          },
        }),
      )
    } else {
      dispatch(entitiesActions.providerCreated(makeAgentProvider(draft)))
    }
    if (importModels && probe.models) {
      for (const info of probe.models) {
        if (!selected.has(info.id)) continue
        const id = `${draft.id}/${info.id}`
        if (allModels.some((model) => model.id === id)) continue
        dispatch(
          entitiesActions.modelCreated(
            makeAgentModel({
              providerId: draft.id,
              providerModelId: info.id,
              label: info.id,
              billing: 'free',
              builtin: false,
            }),
          ),
        )
      }
    }
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent
        title={t(editing ? 'agents.providers.edit' : 'agents.providers.add')}
        description={t('agents.wizard.description')}
        className="w-[min(94vw,600px)]"
      >
        <div className="flex flex-col gap-3 border-t border-line px-5 pb-0 pt-3">
          <WizardSteps step={step} editing={editing} />
          {step === 'preset' ? <PresetStep onPick={pickPreset} /> : null}
          {step === 'config' ? <ConfigStep form={form} onChange={patchForm} /> : null}
          {step === 'connect' ? (
            <ConnectStep
              form={form}
              testModelId={testModelId}
              onTestModelChange={setTestModelId}
              onTest={runTest}
              test={probe.test}
              models={probe.models}
              modelsState={probe.modelsState}
              selected={selected}
              onToggleModel={(id) =>
                setSelected((current) => {
                  const next = new Set(current)
                  if (next.has(id)) next.delete(id)
                  else next.add(id)
                  return next
                })
              }
              existingModelIds={existingModelIds}
              providerId={draft.id}
              env={draft.apiKeyEnv}
            />
          ) : null}

          <div className="flex items-center justify-between gap-2 border-t border-line py-3">
            <div>
              {step === 'connect' ? (
                <Button variant="ghost" size="sm" onClick={() => setStep('config')}>
                  <ArrowLeft className="size-3.5" />
                  {t('agents.wizard.back')}
                </Button>
              ) : null}
            </div>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="sm" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              {step === 'config' ? (
                <Button size="sm" disabled={!valid} onClick={goConnect}>
                  {t('agents.wizard.next')}
                </Button>
              ) : null}
              {step === 'connect' ? (
                <>
                  <Button variant="secondary" size="sm" disabled={!valid} onClick={() => save(false)}>
                    {t('agents.wizard.save')}
                  </Button>
                  {probe.models && selected.size > 0 ? (
                    <Button size="sm" disabled={!valid} onClick={() => save(true)}>
                      {t('agents.wizard.import', { n: selected.size })}
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
