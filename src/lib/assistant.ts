// P0 — the page-side global assistant coordinator.
//
// Local deterministic commands (capture / navigate / quick prompt) run without
// a model call. Everything else goes through `assistant:ask` on the backend,
// then `assistant:apply` / `assistant:undo` when the user confirms an action.
import { store } from '@/store'
import type { RootState } from '@/store'
import { uiActions } from '@/store/uiSlice'
import { entitiesActions } from '@/store/librarySlice'
import { selectLanguage, selectTags } from '@/store/selectors'
import { call, isDesktop } from '@/lib/bridge'
import { runDockCommand } from '@/lib/dockCommands'
import { navigateTodoLink } from '@/lib/todoLinks'
import { dayKey } from '@/shared/dates'
import { translate, type MessageKey, type Vars } from '@/i18n/translations'
import {
  buildAssistantContext,
  parseAssistantLocalCommand,
  type AssistantAction,
  type AssistantContext,
} from '@/shared/assistant'
import { makeTag, makeTask, parseQuickAdd } from '@/lib/tasks'
import type { Memo, Project, Proposal, Tag, Task, When } from '@/shared/types'

export interface AssistantAskResult {
  ok: boolean
  reply?: string
  actions?: AssistantAction[]
  needsConfirm?: boolean
  rejected?: string[]
  error?: string
  code?: string
  model?: string
}

export interface AssistantApplyResult {
  ok: boolean
  results?: { kind: string; ok: boolean; taskId?: string; memoId?: string; uri?: string }[]
  canUndo?: boolean
  error?: string
}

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
      }),
    )
    return true
  }

  const tags: Tag[] = selectTags(current)
  const { defaultProjectId, defaultWhen } = defaultCaptureContext(current)
  const parsed = parseQuickAdd(command.text, {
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
    }),
  )
  store.dispatch(uiActions.showToast({ message: reply }))
  return true
}

function friendlyError(code: string | undefined): string {
  if (!code) return tr('assistant.errorUnavailable')
  if (code === 'NO_READY_MODEL') return tr('assistant.errorNoModel')
  return code
}

/**
 * Ask the global assistant. Local commands win first; otherwise one bounded
 * backend round-trip returns a reply and optional pending actions.
 */
export async function askAssistant(input: string): Promise<void> {
  const text = input.trim()
  if (!text) return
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
    }),
  )

  try {
    const result = await call<AssistantAskResult>('assistant:ask', {
      text,
      context: currentAssistantContext(),
    })
    if (!result?.ok) {
      store.dispatch(
        uiActions.patchAssistant({
          status: 'error',
          reply: '',
          actions: [],
          needsConfirm: false,
          rejected: [],
          error: friendlyError(result?.code ?? result?.error),
          applied: false,
          canUndo: false,
        }),
      )
      return
    }
    const actions = Array.isArray(result.actions) ? result.actions : []
    const needsConfirm = Boolean(result.needsConfirm ?? actions.length > 0)
    store.dispatch(
      uiActions.patchAssistant({
        status: 'ok',
        reply: result.reply ?? '',
        actions,
        needsConfirm,
        rejected: Array.isArray(result.rejected) ? result.rejected : [],
        error: '',
        applied: false,
        canUndo: false,
      }),
    )
  } catch (error) {
    store.dispatch(
      uiActions.patchAssistant({
        status: 'error',
        reply: '',
        actions: [],
        needsConfirm: false,
        rejected: [],
        error: error instanceof Error ? error.message : tr('assistant.errorUnavailable'),
        applied: false,
        canUndo: false,
      }),
    )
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

/** Undo the last applied assistant action batch. */
export async function undoAssistantActions(): Promise<void> {
  if (!isDesktop) return
  try {
    const result = await call<{ ok?: boolean; error?: string }>('assistant:undo')
    if (!result?.ok) {
      store.dispatch(uiActions.showToast({ message: result?.error ?? tr('assistant.undoFailed') }))
      return
    }
    store.dispatch(uiActions.patchAssistant({ canUndo: false, applied: false }))
    store.dispatch(uiActions.showToast({ message: tr('assistant.undone') }))
  } catch (error) {
    store.dispatch(
      uiActions.showToast({
        message: error instanceof Error ? error.message : tr('assistant.undoFailed'),
      }),
    )
  }
}
