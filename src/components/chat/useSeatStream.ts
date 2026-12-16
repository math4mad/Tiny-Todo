import { useEffect, useRef, useState } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectProjectById } from '@/store/selectors'
import { makeChatMessage } from '@/lib/tasks'
import { isDesktop } from '@/lib/bridge'
import { onSeatEvent, respondSeat, sendSeatMessage } from '@/lib/seatChat'
import { seatInfo } from '@/lib/seats'
import { threadKeyFor, threadKeyWithSeat } from '@/shared/seatChat'
import { seatStatus, type SeatState } from '@/shared/seats'
import { refreshFromServer } from '@/lib/sync'
import { useT } from '@/i18n'
import type { ChatAttachment, ChatContextRef, ChatQuoteRef, ChatTimelineItem } from '@/shared/types'
import type { ChatScope } from './ChatThread'

export interface StreamingReplyState {
  runId: string
  seat: string
  threadKey: string
  text: string
  tools: { name: string; status: 'start' | 'end' | 'error'; summary: string }[]
  timeline: ChatTimelineItem[]
  permission: { requestId: string; title: string; message: string } | null
}

/**
 * Stage 31 (S2) / P1 — the seat answer streams into this hook instead of the
 * library (one save per reply, not per token); P1 also persists the tool and
 * permission timeline on the finished reply and supports pi steering.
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
  const streamingRef = useRef<StreamingReplyState | null>(null)

  const updateStreaming = (
    updater: (current: StreamingReplyState) => StreamingReplyState,
  ): void => {
    const current = streamingRef.current
    if (!current) return
    const next = updater(current)
    streamingRef.current = next
    setStreaming(next)
  }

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

  // Stage 31 (S2) — the seat streams its answer as events; the finished text
  // and its tool / permission timeline are written once, when `done` arrives.
  useEffect(() => {
    return onSeatEvent((event) => {
      const current = streamingRef.current
      if (!current || current.runId !== event.runId) return
      if (event.kind === 'delta') {
        updateStreaming((state) => ({ ...state, text: state.text + event.text }))
        return
      }
      if (event.kind === 'permission') {
        updateStreaming((state) => ({
          ...state,
          permission: {
            requestId: event.requestId,
            title: event.title,
            message: event.message,
          },
          timeline: [
            ...state.timeline,
            {
              kind: 'permission',
              requestId: event.requestId,
              title: event.title,
              message: event.message,
            },
          ],
        }))
        return
      }
      if (event.kind === 'tool') {
        updateStreaming((state) => ({
          ...state,
          tools: [...state.tools, { name: event.name, status: event.status, summary: event.summary }],
          timeline: [
            ...state.timeline,
            { kind: 'tool', name: event.name, status: event.status, summary: event.summary },
          ],
        }))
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
              meta: {
                seat: current.seat,
                sessionId: event.sessionId ?? undefined,
                ...(current.timeline.length > 0 ? { timeline: current.timeline } : {}),
              },
            }),
          ),
        )
        streamingRef.current = null
        setStreaming(null)
        void refreshFromServer()
      }
    })
  }, [dispatch, scope.projectId, scopeTaskId, t])

  /** Answer a permission request and keep the persisted timeline in sync. */
  const respondPermission = async (requestId: string, allow: boolean): Promise<void> => {
    const current = streamingRef.current
    if (!current) return
    await respondSeat(current.threadKey, requestId, allow)
    updateStreaming((state) => ({
      ...state,
      permission: state.permission?.requestId === requestId ? null : state.permission,
      timeline: state.timeline.map((item) =>
        item.kind === 'permission' && item.requestId === requestId
          ? { ...item, decision: allow ? ('allow' as const) : ('deny' as const) }
          : item,
      ),
    }))
  }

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
    quotes: ChatQuoteRef[] = [],
    attachments: ChatAttachment[] = [],
    steer = false,
  ) => {
    // Always read fresh: the chips next to the title can be toggled while this
    // thread is open, and a stale `seats: []` would silently refuse to send.
    const info = await seatInfo()
    setSeatState(info)
    const probe = info.seats.find((item) => item.id === seat)
    const attached = project?.id ? info.attached[project.id]?.includes(seat) : false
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
    if (!steer) {
      const pending: StreamingReplyState = {
        runId: '',
        seat,
        threadKey: key,
        text: '',
        tools: [],
        timeline: [],
        permission: null,
      }
      streamingRef.current = pending
      setStreaming(pending)
    }
    const result = await sendSeatMessage({
      threadKey: key,
      backend: seat,
      cwd: project.repo.target,
      text: prompt,
      projectId: project.id,
      ...(contextRefs.length ? { contextRefs } : {}),
      ...(quotes.length ? { quotes } : {}),
      ...(attachments.length ? { attachments } : {}),
      ...(steer ? { steer: true } : {}),
    })
    if (result.ok && result.steered) {
      dispatch(uiActions.showToast({ message: t('chat.steered') }))
      return
    }
    if (!result.ok || !result.runId) {
      if (!steer) {
        streamingRef.current = null
        setStreaming(null)
      }
      dispatch(uiActions.showToast({ message: t('chat.seatFailed', { error: result.error ?? '?' }) }))
      return
    }
    const current = streamingRef.current
    const next: StreamingReplyState =
      current && current.threadKey === key && current.runId === ''
        ? { ...current, runId: result.runId }
        : {
            runId: result.runId,
            seat,
            threadKey: key,
            text: '',
            tools: [],
            timeline: [],
            permission: null,
          }
    streamingRef.current = next
    setStreaming(next)
  }

  return { streaming, setStreaming, askSeat, respondPermission }
}
