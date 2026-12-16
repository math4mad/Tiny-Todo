import { useCallback, useState } from 'react'
import type { AgentModel, AgentProvider } from '@/shared/types'
import { call } from '@/lib/bridge'

export interface ProbeModel {
  id: string
  owned_by?: string
}

export type ProbeStatus = 'idle' | 'testing' | 'ok' | 'fail'

export interface ProbeOutcome {
  status: ProbeStatus
  ms?: number
  text?: string
  errorCode?: string | null
  detail?: string
}

export interface ModelsOutcome {
  status: 'idle' | 'loading' | 'ok' | 'fail'
  ms?: number
  errorCode?: string | null
  detail?: string
}

interface TestResponse {
  ok: boolean
  status: number
  ms: number
  text: string
  error: string
  errorCode?: string | null
}

interface ModelsResponse {
  ok: boolean
  status: number
  ms: number
  models: ProbeModel[]
  error: string
  errorCode?: string | null
}

function probeModel(provider: AgentProvider, modelId: string): AgentModel {
  const stamp = new Date().toISOString()
  return {
    id: `${provider.id}/${modelId}`,
    providerId: provider.id,
    providerModelId: modelId,
    label: modelId,
    billing: 'free',
    enabled: true,
    builtin: false,
    order: 0,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
  }
}

/**
 * Stage 61 — connection test (`agents:test`) then model discovery
 * (`agents:models`, GET /models). A successful test automatically asks the
 * provider what it offers; both responses carry an error code the wizard
 * maps to MISSING_API_KEY / PROVIDER_UNAVAILABLE / MODEL_CALL_FAILED.
 */
export function useProviderProbe() {
  const [test, setTest] = useState<ProbeOutcome>({ status: 'idle' })
  const [models, setModels] = useState<ProbeModel[] | null>(null)
  const [modelsState, setModelsState] = useState<ModelsOutcome>({ status: 'idle' })

  const reset = useCallback(() => {
    setTest({ status: 'idle' })
    setModels(null)
    setModelsState({ status: 'idle' })
  }, [])

  const run = useCallback(
    async (provider: AgentProvider, modelId: string): Promise<ProbeModel[] | null> => {
      setTest({ status: 'testing' })
      setModels(null)
      setModelsState({ status: 'idle' })
      let matched: TestResponse
      try {
        matched = await call<TestResponse>('agents:test', {
          provider,
          model: probeModel(provider, modelId),
        })
      } catch (cause) {
        setTest({
          status: 'fail',
          errorCode: 'MODEL_CALL_FAILED',
          detail: cause instanceof Error ? cause.message : String(cause),
        })
        return null
      }
      if (!matched.ok) {
        setTest({
          status: 'fail',
          ms: matched.ms,
          errorCode: matched.errorCode ?? null,
          detail: matched.error,
        })
        return null
      }
      setTest({ status: 'ok', ms: matched.ms, text: matched.text })
      setModelsState({ status: 'loading' })
      try {
        const listed = await call<ModelsResponse>('agents:models', { provider })
        if (!listed.ok) {
          setModelsState({
            status: 'fail',
            ms: listed.ms,
            errorCode: listed.errorCode ?? null,
            detail: listed.error,
          })
          return null
        }
        setModels(listed.models)
        setModelsState({ status: 'ok', ms: listed.ms })
        return listed.models
      } catch (cause) {
        setModelsState({
          status: 'fail',
          errorCode: 'MODEL_CALL_FAILED',
          detail: cause instanceof Error ? cause.message : String(cause),
        })
        return null
      }
    },
    [],
  )

  return { test, models, modelsState, run, reset }
}
