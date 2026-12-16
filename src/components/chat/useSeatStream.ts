import { useEffect, useRef, useState } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectProjectById } from '@/store/selectors'
import { makeChatMessage } from '@/lib/tasks'
import { isDesktop } from '@/lib/bridge'
import { onSeatEvent, sendSeatMessage } from '@/lib/seatChat'
import { seatInfo } from '@/lib/seats'
import { threadKeyFor, threadKeyWithSeat } from '@/shared/seatChat'
import { seatStatus, type SeatState } from '@/shared/seats'
import { refreshFromServer } from '@/lib/sync'
import { useT } from '@/i18n'
import type { ChatContextRef } from '@/shared/types'
import type { ChatScope } from './ChatThread'

export interface StreamingReplyState {
  runId: string
  seat: string
  threadKey: string
  text: string
  tools: { name: string; status: 'start' | 'end' | 'error'; summary: string }[]
  permission: { requestId: string; title: string; message: string } | null
}

/**
 * Stage 31 (S2) — the seat answer streams into this hook instead of the
 * library: one save per reply instead of one per token.
 */
export function useSeatStream(scope: ChatScope) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const project = useAppSelector((state) => selectProjectById(state, scope.projectId))
  const scopeTaskId = scope.kind === 'task' ? scope.taskId : null
  // Stage 31 (S2) — a seat answer streams in here, not in the library: one save
  // per reply instead of one per token.
  const [, setSeatState] = useState<SeatState | null>(null)
  const [streaming, setStreaming] = useState<StreamingReplyState | null>(null)
  const streamingRef = useRef<{ runId: string; seat: string; threadKey: string; text: string } | null>(
    null,
  )

  // Which seats this project has attached (the chip decides that).
  useEffect(() => {
    if (!isDesktop || !project?.id) return
    let live = true
    void seatInfo().then((next) => {
      if (live) setSeatState(next)
    })
    return () => {
      live = false
    }
  }, [project?.id])

  // Stage 31 (S2) — the seat streams its answer as events; the finished text is
  // written once, when the run reports `done`.
  useEffect(() => {
    return onSeatEvent((event) => {
      const current = streamingRef.current
      if (!current || current.runId !== event.runId) return
      if (event.kind === 'delta') {
        streamingRef.current = { ...current, text: current.text + event.text }
        setStreaming((state) => (state ? { ...state, text: state.text + event.text } : state))
        return
      }
      if (event.kind === 'permission') {
        setStreaming((state) =>
          state
            ? {
                ...state,
                permission: {
                  requestId: event.requestId,
                  title: event.title,
                  message: event.message,
                },
              }
            : state,
        )
        return
      }
      if (event.kind === 'tool') {
        setStreaming((state) =>
          state ? { ...state, tools: [...state.tools, { name: event.name, status: event.status, summary: event.summary }] } : state,
        )
        return
      }
      if (event.kind === 'error') {
        streamingRef.current = null
        setStreaming(null)
        dispatch(uiActions.showToast({ message: t('chat.seatFailed', { error: event.message }) }))
        return
      }
      if (event.kind === 'done') {
        const text = event.text.trim() || t('chat.seatEmpty')
        dispatch(
          entitiesActions.chatMessageCreated(
            makeChatMessage({
              taskId: scopeTaskId,
              projectId: scope.projectId ?? null,
              sender: 'agent',
              content: text,
              agentName: current.seat,
              meta: { seat: current.seat, sessionId: event.sessionId ?? undefined },
            }),
          ),
        )
        streamingRef.current = null
        setStreaming(null)
        void refreshFromServer()
      }
    })
  }, [dispatch, scope.projectId, scopeTaskId, t])

  /**
   * Stage 31 (S2) — hand the prompt to the CLI seat.
   *
   * The seat must be attached to the project (the chip next to the title) and
   * the project needs a local folder, because that folder is the CLI's cwd —
   * it decides which AGENTS.md, tools and history the agent sees.
   */
  const askSeat = async (
    seat: 'pi' | 'opencode',
    prompt: string,
    contextRefs: ChatContextRef[] = [],
  ) => {
    // Always read fresh: the chips next to the title can be toggled while this
    // thread is open, and a stale `seats: []` would silently refuse to send.
    const info = await seatInfo()
    setSeatState(info)
    const probe = info.seats.find((item) => item.id === seat)
    const attached = project?.id ? info.attached[project.id]?.includes(seat) : false
    console.warn('[seat] ask', {
      seat,
      installed: probe?.installed ?? null,
      attached,
      folder: project?.repo?.target ?? null,
      seats: info.seats.length,
    })
    if (!probe) {
      dispatch(uiActions.showToast({ message: t('chat.seatProbeFailed') }))
      return
    }
    if (!probe.installed) {
      dispatch(uiActions.showToast({ message: t('chat.seatMissing', { name: seat }) }))
      return
    }
    if (!attached) {
      dispatch(uiActions.showToast({ message: t('chat.seatNotAttached', { name: seat }) }))
      return
    }
    if (seatStatus(probe) === 'login') {
      dispatch(uiActions.showToast({ message: t('seat.loginHint', { name: seat }) }))
      return
    }
    if (project?.repo?.kind !== 'local' || !project.repo.target) {
      dispatch(uiActions.showToast({ message: t('chat.seatNoFolder') }))
      return
    }
    const key = threadKeyWithSeat(threadKeyFor({ taskId: scopeTaskId, projectId: scope.projectId }), seat)
    const result = await sendSeatMessage({
      threadKey: key,
      backend: seat,
      cwd: project.repo.target,
      text: prompt,
      projectId: project.id,
      ...(contextRefs.length ? { contextRefs } : {}),
    })
    if (!result.ok || !result.runId) {
      dispatch(uiActions.showToast({ message: t('chat.seatFailed', { error: result.error ?? '?' }) }))
      return
    }
    streamingRef.current = { runId: result.runId, seat, threadKey: key, text: '' }
    setStreaming({ runId: result.runId, seat, threadKey: key, text: '', tools: [], permission: null })
  }

  return { streaming, setStreaming, askSeat }
}
