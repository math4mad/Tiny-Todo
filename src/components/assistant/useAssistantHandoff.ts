import { useCallback, useMemo, useState } from 'react'
import { call, isDesktop } from '@/lib/bridge'
import { useT } from '@/i18n'
import type { MessageKey } from '@/i18n/translations'
import {
  isHandoffConfirmed,
  type HandoffCandidate,
  type HandoffDraft,
  type HandoffReceipt,
  type HandoffSendReceipt,
  type HandoffSendResult,
  type HandoffTargetsResult,
} from '@/shared/handoff'

export type HandoffPhase = 'idle' | 'loading' | 'pick' | 'confirm' | 'sending' | 'sent' | 'error'

export interface HandoffState {
  phase: HandoffPhase
  taskId: string | null
  instruction: string
  draft: HandoffDraft | null
  candidates: HandoffCandidate[]
  threadId: string | null
  receipt: HandoffSendReceipt | null
  followUp: HandoffReceipt | null
  receiptBusy: boolean
  error: string
}

const IDLE: HandoffState = {
  phase: 'idle',
  taskId: null,
  instruction: '',
  draft: null,
  candidates: [],
  threadId: null,
  receipt: null,
  followUp: null,
  receiptBusy: false,
  error: '',
}

function errorText(code: string | undefined, fallback: MessageKey): MessageKey {
  switch (code) {
    case 'no_match':
      return 'assistant.handoff.error.no_match'
    case 'auth':
      return 'assistant.handoff.error.auth'
    case 'unreachable':
      return 'assistant.handoff.error.unreachable'
    case 'invalid':
      return 'assistant.handoff.error.invalid'
    case 'confirmation_required':
      return 'assistant.handoff.error.confirmation_required'
    case 'no_task':
      return 'assistant.handoff.error.no_task'
    default:
      return fallback
  }
}

/** Local, cancel-safe state machine for the confirmed T3 handoff dialog. */
export function useAssistantHandoff() {
  const { t } = useT()
  const [state, setState] = useState<HandoffState>(IDLE)

  const patch = useCallback((changes: Partial<HandoffState>) => {
    setState((current) => ({ ...current, ...changes }))
  }, [])

  const reset = useCallback(() => {
    setState(IDLE)
  }, [])

  const lookup = useCallback(
    async (taskId: string, instruction: string) => {
      if (!isDesktop) {
        setState({ ...IDLE, phase: 'error', taskId, instruction, error: t('assistant.handoff.error.desktop') })
        return
      }
      if (!taskId) {
        setState({ ...IDLE, phase: 'error', error: t('assistant.handoff.error.no_task') })
        return
      }
      setState({
        ...IDLE,
        phase: 'loading',
        taskId,
        instruction,
      })
      try {
        const result = await call<HandoffTargetsResult>('assistant:handoffTargets', {
          taskId,
          instruction,
        })
        if (!result?.ok) {
          const key = errorText(result?.code, 'assistant.handoff.error.generic')
          setState({
            ...IDLE,
            phase: 'error',
            taskId,
            instruction,
            draft: result?.draft ?? null,
            error: result?.error || t(key),
          })
          return
        }
        const candidates = Array.isArray(result.candidates)
          ? result.candidates
          : result.thread
            ? [result.thread]
            : []
        if (result.match === 'single' && candidates.length === 1) {
          setState({
            ...IDLE,
            phase: 'confirm',
            taskId,
            instruction,
            draft: result.draft ?? null,
            candidates,
            threadId: candidates[0].threadId,
          })
          return
        }
        setState({
          ...IDLE,
          phase: 'pick',
          taskId,
          instruction,
          draft: result.draft ?? null,
          candidates,
          threadId: null,
        })
      } catch (error) {
        setState({
          ...IDLE,
          phase: 'error',
          taskId,
          instruction,
          error: error instanceof Error ? error.message : t('assistant.handoff.error.generic'),
        })
      }
    },
    [t],
  )

  const chooseThread = useCallback(
    (threadId: string) => {
      setState((current) => {
        if (!current.candidates.some((candidate) => candidate.threadId === threadId)) {
          return current
        }
        return { ...current, threadId, phase: 'confirm', error: '' }
      })
    },
    [],
  )

  /** Explicit user confirmation only — cancelling never reaches the backend. */
  const confirmSend = useCallback(
    async (confirmed: boolean) => {
      if (!isHandoffConfirmed(confirmed)) {
        reset()
        return
      }
      const snapshot = state
      setState((current) => ({ ...current, phase: 'sending', error: '' }))
      if (!snapshot.taskId || !snapshot.threadId || !snapshot.draft) {
        setState({ ...IDLE, phase: 'error', error: t('assistant.handoff.error.no_task') })
        return
      }
      try {
        const result = await call<HandoffSendResult>('assistant:handoffSend', {
          taskId: snapshot.taskId,
          threadId: snapshot.threadId,
          instruction: snapshot.instruction,
          confirm: true,
        })
        if (!result?.ok || !result.receipt) {
          const key = errorText(result?.code, 'assistant.handoff.error.generic')
          setState((current) => ({
            ...current,
            phase: 'error',
            draft: result?.draft ?? current.draft,
            error: result?.error || t(key),
          }))
          return
        }
        setState((current) => ({
          ...current,
          phase: 'sent',
          draft: result.draft ?? current.draft,
          receipt: result.receipt ?? null,
          followUp: null,
          error: '',
        }))
      } catch (error) {
        setState((current) => ({
          ...current,
          phase: 'error',
          error: error instanceof Error ? error.message : t('assistant.handoff.error.generic'),
        }))
      }
    },
    [reset, state, t],
  )

  const checkReceipt = useCallback(async () => {
    if (!state.threadId) return
    patch({ receiptBusy: true })
    try {
      const result = await call<{ ok: boolean; receipt?: HandoffReceipt; code?: string; error?: string }>(
        'assistant:handoffReceipt',
        {
          threadId: state.threadId,
          runId: state.receipt?.runId,
          timeoutMs: 15_000,
        },
      )
      if (!result?.ok || !result.receipt) {
        const key = errorText(result?.code, 'assistant.handoff.error.generic')
        patch({ receiptBusy: false, error: result?.error || t(key) })
        return
      }
      patch({ receiptBusy: false, followUp: result.receipt })
    } catch (error) {
      patch({
        receiptBusy: false,
        error: error instanceof Error ? error.message : t('assistant.handoff.error.generic'),
      })
    }
  }, [patch, state.receipt?.runId, state.threadId, t])

  const api = useMemo(
    () => ({
      state,
      patch,
      reset,
      lookup,
      chooseThread,
      confirmSend,
      checkReceipt,
    }),
    [state, patch, reset, lookup, chooseThread, confirmSend, checkReceipt],
  )
  return api
}
