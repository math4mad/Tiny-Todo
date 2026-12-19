// P1 — the page-side global assistant coordinator.
//
// Local deterministic commands (capture / navigate / quick prompt) run without
// a model call. Everything else streams through `assistant:ask` (tool loop on
// the backend), keeps a short device-local history and applies confirmed
// actions through `assistant:apply` / `assistant:undo`.
import { store } from '@/store'
import type { RootState } from '@/store'
import { uiActions } from '@/store/uiSlice'
import { entitiesActions } from '@/store/librarySlice'
import { selectLanguage, selectTags } from '@/store/selectors'
import { call, isDesktop, on } from '@/lib/bridge'
import { runDockCommand } from '@/lib/dockCommands'
import { navigateTodoLink } from '@/lib/todoLinks'
import { dayKey } from '@/shared/dates'
import { parseCaptureInput } from '@/lib/captureParse'
import { translate, type MessageKey, type Vars } from '@/i18n/translations'
import {
  appendAssistantHistory,
  buildAssistantContext,
  normalizeAssistantHistory,
  parseAssistantLocalCommand,
  visibleAssistantReply,
  type AssistantAction,
  type AssistantContext,
  type AssistantHistoryTurn,
  type AssistantStreamEvent,
} from '@/shared/assistant'
import { makeMemo, makeTag, makeTask } from '@/lib/tasks'
import { cachedAssistantSettings } from '@/lib/assistantSettings'
import { speakAssistantReply, stopAssistantSpeech } from '@/lib/speech'
import { createId, type Memo, type Project, type Proposal, type Tag, type Task, type When } from '@/shared/types'

export interface AssistantAskResult {
  ok: boolean
  requestId?: string
  reply?: string
  actions?: AssistantAction[]
  needsConfirm?: boolean
  rejected?: string[]
  error?: string
  code?: string
  model?: string
  steps?: number
  toolRuns?: number
}

export interface AssistantApplyResult {
  ok: boolean
  results?: { kind: string; ok: boolean; taskId?: string; memoId?: string; uri?: string }[]
  canUndo?: boolean
  undoCount?: number
  error?: string
}

const HISTORY_KEY = 'todo.assistant.history'
let activeRequestId: string | null = null

function state(): RootState {
  return store.getState() as RootState
}

function tr(key: MessageKey, vars?: Vars): string {
  return translate(selectLanguage(state()), key, vars)
}

function liveProjects(current: RootState): Project[] {
  return Object.values(current.entities.projects.entities).filter(
    (project): project is Project => Boolean(project && !project.deletedAt),
  )
}

function liveTasks(current: RootState): Task[] {
  return Object.values(current.entities.tasks.entities).filter(
    (task): task is Task => Boolean(task && !task.deletedAt),
  )
}

function liveMemos(current: RootState): Memo[] {
  return Object.values(current.entities.memos.entities).filter(
    (memo): memo is Memo => Boolean(memo && !memo.deletedAt),
  )
}

function liveProposals(current: RootState): Proposal[] {
  return Object.values(current.entities.proposals.entities).filter(
    (proposal): proposal is Proposal => Boolean(proposal && !proposal.deletedAt),
  )
}

/** Build the bounded context for the current page / selection. */
export function currentAssistantContext(current: RootState = state()): AssistantContext {
  return buildAssistantContext({
    now: new Date(),
    lang: selectLanguage(current),
    view: current.ui.view,
    selectedTaskId: current.ui.selectedTaskId,
    memoId: current.ui.memoId,
    focusedProposalId: current.ui.focusedProposalId,
    projects: liveProjects(current),
    tasks: liveTasks(current),
    memos: liveMemos(current),
    proposals: liveProposals(current),
  })
}

function persistHistory(history: AssistantHistoryTurn[]): void {
  const bounded = normalizeAssistantHistory(history)
  store.dispatch(uiActions.setAssistantHistory(bounded))
  try {
    if (bounded.length > 0) localStorage.setItem(HISTORY_KEY, JSON.stringify(bounded))
    else localStorage.removeItem(HISTORY_KEY)
  } catch {
    // storage refusal keeps the in-memory history for this session
  }
}

export function loadAssistantHistory(): void {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? 'null')
    store.dispatch(uiActions.setAssistantHistory(normalizeAssistantHistory(raw)))
  } catch {
    store.dispatch(uiActions.setAssistantHistory([]))
  }
}

export function clearAssistantHistory(): void {
  persistHistory([])
}

function defaultCaptureContext(current: RootState): {
  defaultProjectId: string | null
  defaultWhen: When
} {
  const projects = liveProjects(current)
  const view = current.ui.view
  const defaultProjectId =
    view.kind === 'project'
      ? (view.id ?? null)
      : view.kind === 'area'
        ? (projects.find((project) => project.areaId === view.id)?.id ?? null)
        : current.ui.filter.scope.kind === 'project'
          ? current.ui.filter.scope.id
          : null
  const defaultWhen: When =
    view.kind === 'today'
      ? dayKey()
      : view.kind === 'upcoming'
        ? dayKey(new Date(Date.now() + 86_400_000))
        : view.kind === 'someday'
          ? 'someday'
          : null
  return { defaultProjectId, defaultWhen }
}

function runLocalCommand(text: string): boolean {
  const current = state()
  const projects = liveProjects(current)
  const command = parseAssistantLocalCommand(text, projects)
  if (!command) return false

  if (command.kind === 'quick_prompt') {
    store.dispatch(uiActions.resetAssistant())
    void runDockCommand(command.id)
    return true
  }

  if (command.kind === 'navigate') {
    const handled = navigateTodoLink(command.uri, {
      dispatch: store.dispatch,
      projects,
      memos: liveMemos(current),
      tasks: liveTasks(current),
      proposals: liveProposals(current),
    })
    if (!handled) return false
    store.dispatch(uiActions.setAutopilotInputOpen(false))
    store.dispatch(
      uiActions.patchAssistant({
        status: 'ok',
        reply: tr('assistant.navigated', { label: command.label }),
        actions: [],
        needsConfirm: false,
        rejected: [],
        error: '',
        applied: false,
        canUndo: false,
        activity: '',
      }),
    )
    return true
  }

  const tags: Tag[] = selectTags(current)
  const { defaultProjectId, defaultWhen } = defaultCaptureContext(current)
  const { split, parsed } = parseCaptureInput(command.text, {
    projects,
    tags,
    defaultProjectId,
    defaultWhen,
  })
  if (!parsed.title.trim()) return false

  const newTagIds = parsed.newTags.map((title) => {
    const tag = makeTag({ title })
    store.dispatch(entitiesActions.tagCreated(tag))
    return tag.id
  })
  const task = makeTask({
    title: parsed.title,
    notes: split.notes,
    projectId: parsed.projectId,
    when: parsed.when,
    priority: parsed.priority,
    tagIds: [...new Set([...parsed.tagIds, ...newTagIds])],
  })
  store.dispatch(entitiesActions.taskCreated(task))
  const reply = tr('assistant.createdTask', { title: task.title })
  store.dispatch(
    uiActions.patchAssistant({
      status: 'ok',
      reply,
      actions: [],
      needsConfirm: false,
      rejected: [],
      error: '',
      applied: false,
      canUndo: false,
      activity: '',
    }),
  )
  store.dispatch(uiActions.showToast({ message: reply }))
  return true
}

function friendlyError(code: string | undefined, detail?: string): string {
  if (!code) return detail || tr('assistant.errorUnavailable')
  if (code === 'NO_READY_MODEL' || code === 'PI_UNAVAILABLE') return tr('assistant.errorPiUnavailable')
  if (code === 'PI_BUSY') return tr('assistant.errorPiBusy')
  if (code === 'TIMEOUT') return tr('assistant.errorTimeout')
  if (code === 'MODEL_CALL_FAILED') return detail || tr('assistant.errorUnavailable')
  if (code === 'DISABLED') return tr('assistant.errorDisabled')
  if (code === 'WRITE_DISABLED') return tr('assistant.errorWriteDisabled')
  if (code === 'EMPTY_PROMPT') return tr('assistant.errorEmpty')
  return code
}

/** Stop the in-flight assistant request, keeping any streamed partial reply. */
export function stopAssistant(): void {
  stopAssistantSpeech()
  if (!activeRequestId || !isDesktop) return
  void call('assistant:stop', { requestId: activeRequestId }).catch(() => undefined)
}

/**
 * Ask the global assistant. Local commands win first; otherwise one bounded
 * backend request streams deltas, may run read-only tools, and returns pending
 * actions for confirmation.
 */
export async function askAssistant(input: string): Promise<void> {
  const text = input.trim()
  if (!text) return
  stopAssistantSpeech()
  if (runLocalCommand(text)) return

  if (!isDesktop) {
    store.dispatch(
      uiActions.patchAssistant({
        status: 'error',
        reply: '',
        actions: [],
        needsConfirm: false,
        rejected: [],
        error: tr('assistant.errorUnavailable'),
        applied: false,
        canUndo: false,
        activity: '',
      }),
    )
    return
  }

  store.dispatch(
    uiActions.patchAssistant({
      status: 'thinking',
      reply: '',
      actions: [],
      needsConfirm: false,
      rejected: [],
      error: '',
      applied: false,
      canUndo: false,
      activity: '',
    }),
  )

  const requestId = createId('ast')
  activeRequestId = requestId
  let streamBuffer = ''
  const off = on('assistant:event', (payload) => {
    const event = payload as AssistantStreamEvent
    if (!event || event.requestId !== requestId) return
    if (event.kind === 'delta') {
      streamBuffer += event.text
      store.dispatch(
        uiActions.patchAssistant({
          status: 'thinking',
          reply: visibleAssistantReply(streamBuffer),
          activity: '',
        }),
      )
      return
    }
    if (event.kind === 'status') {
      store.dispatch(uiActions.patchAssistant({ activity: event.status }))
      return
    }
    if (event.kind === 'tool') {
      store.dispatch(
        uiActions.patchAssistant({
          activity:
            event.tool.status === 'start' ? tr('assistant.toolRunning', { name: event.tool.name }) : '',
        }),
      )
    }
  })

  const history = state().ui.assistantHistory
  try {
    const result = await call<AssistantAskResult>('assistant:ask', {
      text,
      context: currentAssistantContext(),
      history,
      requestId,
    })
    if (!result?.ok) {
      if (result?.code === 'CANCELED') {
        const partial = visibleAssistantReply(streamBuffer)
        if (partial.trim()) {
          persistHistory(appendAssistantHistory(history, text, partial))
        }
        store.dispatch(
          uiActions.patchAssistant({
            status: partial ? 'ok' : 'idle',
            reply: partial,
            actions: [],
            needsConfirm: false,
            rejected: [],
            error: '',
            applied: false,
            canUndo: false,
            activity: '',
          }),
        )
        store.dispatch(uiActions.showToast({ message: tr('assistant.stopped') }))
        return
      }
      store.dispatch(
        uiActions.patchAssistant({
          status: 'error',
          reply: visibleAssistantReply(streamBuffer),
          actions: [],
          needsConfirm: false,
          rejected: [],
          error: friendlyError(result?.code, result?.error),
          applied: false,
          canUndo: false,
          activity: '',
        }),
      )
      return
    }
    const actions = Array.isArray(result.actions) ? result.actions : []
    const needsConfirm = Boolean(result.needsConfirm ?? actions.length > 0)
    const reply = result.reply ?? visibleAssistantReply(streamBuffer)
    store.dispatch(
      uiActions.patchAssistant({
        status: 'ok',
        reply,
        actions,
        needsConfirm,
        rejected: Array.isArray(result.rejected) ? result.rejected : [],
        error: '',
        applied: false,
        canUndo: false,
        activity: '',
      }),
    )
    if (reply.trim()) {
      persistHistory(appendAssistantHistory(history, text, reply))
      // P2-2 — optional TTS; failures never affect the reply already shown.
      if (cachedAssistantSettings().readAloud) {
        void speakAssistantReply(reply, selectLanguage(state()))
      }
    }
  } catch (error) {
    store.dispatch(
      uiActions.patchAssistant({
        status: 'error',
        reply: visibleAssistantReply(streamBuffer),
        actions: [],
        needsConfirm: false,
        rejected: [],
        error: error instanceof Error ? error.message : tr('assistant.errorUnavailable'),
        applied: false,
        canUndo: false,
        activity: '',
      }),
    )
  } finally {
    off()
    if (activeRequestId === requestId) activeRequestId = null
  }
}

/** Confirm and apply the current pending actions (write actions go through the backend queue). */
export async function applyAssistantPending(): Promise<void> {
  const current = state()
  const actions = current.ui.assistant.actions
  if (actions.length === 0) return
  if (!isDesktop) {
    store.dispatch(uiActions.showToast({ message: tr('assistant.errorUnavailable') }))
    return
  }

  const openUris = actions
    .filter((action): action is Extract<AssistantAction, { kind: 'open_uri' }> => action.kind === 'open_uri')
    .map((action) => action.uri)

  try {
    const result = await call<AssistantApplyResult>('assistant:apply', { actions })
    if (!result?.ok) {
      store.dispatch(uiActions.showToast({ message: result?.error ?? tr('assistant.applyFailed') }))
      return
    }
    store.dispatch(
      uiActions.patchAssistant({
        actions: [],
        needsConfirm: false,
        applied: true,
        canUndo: Boolean(result.canUndo),
      }),
    )
    const latest = state()
    for (const uri of openUris) {
      navigateTodoLink(uri, {
        dispatch: store.dispatch,
        projects: liveProjects(latest),
        memos: liveMemos(latest),
        tasks: liveTasks(latest),
        proposals: liveProposals(latest),
      })
    }
    const count = result.results?.length ?? actions.length
    store.dispatch(uiActions.showToast({ message: tr('assistant.applied', { n: count }) }))
  } catch (error) {
    store.dispatch(
      uiActions.showToast({
        message: error instanceof Error ? error.message : tr('assistant.applyFailed'),
      }),
    )
  }
}

export function dismissAssistantActions(): void {
  store.dispatch(uiActions.patchAssistant({ actions: [], needsConfirm: false }))
}

/** Undo the last applied assistant action batch (the backend keeps a bounded stack). */
export async function undoAssistantActions(): Promise<void> {
  if (!isDesktop) return
  try {
    const result = await call<{ ok?: boolean; error?: string; canUndo?: boolean }>('assistant:undo')
    if (!result?.ok) {
      store.dispatch(uiActions.showToast({ message: result?.error ?? tr('assistant.undoFailed') }))
      return
    }
    store.dispatch(
      uiActions.patchAssistant({
        canUndo: Boolean(result.canUndo),
        applied: Boolean(result.canUndo),
      }),
    )
    store.dispatch(uiActions.showToast({ message: tr('assistant.undone') }))
  } catch (error) {
    store.dispatch(
      uiActions.showToast({
        message: error instanceof Error ? error.message : tr('assistant.undoFailed'),
      }),
    )
  }
}

/** Explicit action: save the current reply as a memo on a chosen task. */
export function saveAssistantReplyAsMemo(taskId: string): boolean {
  const current = state()
  const reply = current.ui.assistant.reply.trim()
  if (!reply || !taskId) return false
  const task = current.entities.tasks.entities[taskId]
  if (!task || task.deletedAt) return false
  const firstLine =
    reply
      .split('\n')
      .map((line) => line.replace(/^#+\s*/, '').trim())
      .find(Boolean) ?? 'Assistant note'
  const memo = makeMemo({
    taskId,
    title: firstLine.slice(0, 80),
    body: reply,
    pinned: false,
  })
  store.dispatch(entitiesActions.memoCreated(memo))
  store.dispatch(uiActions.showToast({ message: tr('assistant.memoSaved') }))
  return true
}
