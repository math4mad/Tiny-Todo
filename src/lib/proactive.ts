/**
 * P2-3 — page coordinator for opt-in proactive assistant suggestions.
 *
 * Sources: due/overdue tasks (periodic check) and autopilot runs finishing or
 * failing (called next to `notifyAgentEvent`). Everything is opt-in via the
 * assistant settings; the shared notification prefs gate switches / quiet
 * hours, and hide-details strips names from the bubble copy.
 */
import { store } from '@/store'
import type { RootState } from '@/store'
import { uiActions } from '@/store/uiSlice'
import { selectLanguage } from '@/store/selectors'
import { addDays, dayKey } from '@/shared/dates'
import { isWriteAssistantAction } from '@/shared/assistant'
import {
  buildDueSuggestion,
  buildRunSuggestion,
  shouldOfferSuggestion,
  suggestionAllowed,
  type AssistantSuggestion,
  type AssistantSuggestionKind,
} from '@/shared/proactive'
import { cachedAssistantSettings } from './assistantSettings'
import type { Task } from '@/shared/types'

const DUE_COOLDOWN_MS = 6 * 60 * 60 * 1000
const RUN_COOLDOWN_MS = 10 * 60 * 1000
const lastOffered = new Map<string, number>()

function state(): RootState {
  return store.getState() as RootState
}

/** Reset process-level cooldowns (tests). */
export function resetProactiveCooldowns(): void {
  lastOffered.clear()
}

function canOffer(kind: AssistantSuggestionKind, key: string, now: number, cooldownMs: number): boolean {
  const current = state()
  const settings = cachedAssistantSettings()
  if (!suggestionAllowed(current.ui.notifications, settings, kind, new Date(now))) return false
  if (!shouldOfferSuggestion({ key, lastAt: lastOffered.get(key), now, cooldownMs })) return false
  if (current.ui.assistant.status === 'thinking') return false
  if (current.ui.assistant.actions.length > 0) return false
  const visible = current.ui.assistantSuggestion
  if (visible && visible.id === key) return false
  return true
}

function present(suggestion: AssistantSuggestion, now: number): boolean {
  const cooldownMs = suggestion.kind === 'due' ? DUE_COOLDOWN_MS : RUN_COOLDOWN_MS
  if (!canOffer(suggestion.kind, suggestion.id, now, cooldownMs)) return false
  lastOffered.set(suggestion.id, now)
  store.dispatch(uiActions.setAssistantSuggestion(suggestion))
  return true
}

/** Check today's due / overdue tasks and offer to move a few to tomorrow. */
export function maybeOfferDueSuggestion(now: Date = new Date()): boolean {
  const current = state()
  const tasks = Object.values(current.entities.tasks.entities).filter(
    (task): task is Task => Boolean(task && !task.deletedAt),
  )
  const today = dayKey(now)
  const suggestion = buildDueSuggestion({
    tasks,
    today,
    tomorrow: addDays(today, 1),
    lang: selectLanguage(current),
    hideDetails: current.ui.notifications.hideDetails,
  })
  if (!suggestion) return false
  return present(suggestion, now.getTime())
}

/** Offer a "review / see why" bubble when an autopilot run ends. */
export function offerRunSuggestion(input: {
  kind: 'done' | 'failed'
  task: Pick<Task, 'id' | 'title'>
  project?: { id: string; key?: string | null } | null
  error?: string | null
  now?: number
}): boolean {
  const current = state()
  const now = input.now ?? Date.now()
  const suggestion = buildRunSuggestion({
    kind: input.kind,
    task: input.task,
    project: input.project ?? null,
    error: input.error ?? null,
    lang: selectLanguage(current),
    hideDetails: current.ui.notifications.hideDetails,
  })
  return present(suggestion, now)
}

/** Open a suggestion in the assistant panel as a confirmable reply + action cards. */
export function openAssistantSuggestion(): boolean {
  const current = state()
  const suggestion = current.ui.assistantSuggestion
  if (!suggestion) return false
  store.dispatch(uiActions.setAssistantSuggestion(null))
  store.dispatch(
    uiActions.patchAssistant({
      status: 'ok',
      reply: suggestion.reply,
      actions: suggestion.actions,
      needsConfirm: suggestion.actions.some(isWriteAssistantAction),
      rejected: [],
      error: '',
      applied: false,
      canUndo: false,
      activity: '',
    }),
  )
  store.dispatch(uiActions.setAutopilotInputOpen(true))
  return true
}

export function dismissAssistantSuggestion(): void {
  store.dispatch(uiActions.setAssistantSuggestion(null))
}
