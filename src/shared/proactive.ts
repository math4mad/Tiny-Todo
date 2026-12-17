/**
 * P2-3 — proactive assistant suggestions (opt-in).
 *
 * Pure builders turn due tasks / finished runs into a confirm-first suggestion
 * with action cards. They never write: actions are validated and applied only
 * after the user opens the suggestion and confirms. The gate reuses the
 * notification preferences (kind switches, quiet hours, hide-details) so a
 * quiet night or lock-screen-safe copy keeps working the same way.
 */
import { translate, type Lang } from '../i18n/translations'
import { notificationAllowed, type NotificationKind, type NotificationPrefs } from './notifications'
import { taskUri } from './uri'
import type { AssistantAction } from './assistant'
import type { AssistantSettings } from './assistantSettings'
import type { Task } from './types'

export type AssistantSuggestionKind = 'due' | 'done' | 'failed'

export interface AssistantSuggestion {
  /** stable dedupe key (per day for due tasks, per task+kind for runs) */
  id: string
  kind: AssistantSuggestionKind
  title: string
  detail: string
  reply: string
  actions: AssistantAction[]
  /** populated for run suggestions so the Dock can jump to the card */
  taskId: string | null
}

export interface DueSuggestionInput {
  tasks: Task[]
  today: string
  tomorrow: string
  lang: Lang
  hideDetails: boolean
  limit?: number
}

function dayOf(task: Task): string | null {
  const when = task.when && task.when !== 'someday' ? task.when : null
  const deadline = task.deadline ?? null
  if (when && deadline) return when < deadline ? when : deadline
  return when ?? deadline
}

/**
 * Tasks that are due today or overdue, ordered by due day then priority.
 * The suggestion offers to move up to `limit` (default 3) to tomorrow; every
 * action still requires confirmation in the assistant panel.
 */
export function buildDueSuggestion(input: DueSuggestionInput): AssistantSuggestion | null {
  const limit = Math.max(1, Math.min(8, input.limit ?? 3))
  const due = input.tasks
    .filter((task) => {
      if (task.deletedAt || task.status !== 'open' || task.stage === 'done') return false
      const day = dayOf(task)
      return Boolean(day && day <= input.today)
    })
    .sort((a, b) => {
      const dayA = dayOf(a) ?? ''
      const dayB = dayOf(b) ?? ''
      return dayA.localeCompare(dayB) || (a.priority ?? 0) - (b.priority ?? 0) || a.id.localeCompare(b.id)
    })
    .slice(0, limit)
  if (due.length === 0) return null

  const n = due.length
  const title = input.hideDetails
    ? translate(input.lang, 'assistant.suggest.dueTitleHidden')
    : translate(input.lang, 'assistant.suggest.dueTitle', { n })
  const reply = translate(input.lang, 'assistant.suggest.dueReply', { n, day: input.tomorrow })
  const actions: AssistantAction[] = due.map((task) => ({
    kind: 'update_task',
    id: task.id,
    patch: { when: input.tomorrow },
  }))
  return {
    id: `due:${input.today}`,
    kind: 'due',
    title,
    detail: reply,
    reply,
    actions,
    taskId: null,
  }
}

export interface RunSuggestionInput {
  kind: 'done' | 'failed'
  task: Pick<Task, 'id' | 'title'>
  project?: { id: string; key?: string | null } | null
  error?: string | null
  lang: Lang
  hideDetails: boolean
}

/** Finished / failed autopilot run → a suggestion that opens the card (no write action). */
export function buildRunSuggestion(input: RunSuggestionInput): AssistantSuggestion {
  const titleName = input.task.title.trim() || input.task.id
  const uri = taskUri(input.project ?? null, input.task.id)
  const detail = (input.error ?? '').trim()
  if (input.kind === 'done') {
    const title = input.hideDetails
      ? translate(input.lang, 'assistant.suggest.runDoneTitleHidden')
      : translate(input.lang, 'assistant.suggest.runDoneTitle', { title: titleName })
    const reply = input.hideDetails
      ? translate(input.lang, 'assistant.suggest.runDoneTitleHidden')
      : translate(input.lang, 'assistant.suggest.runDoneReply', { title: titleName })
    return {
      id: `run:done:${input.task.id}`,
      kind: 'done',
      title,
      detail: reply,
      reply,
      actions: [{ kind: 'open_uri', uri }],
      taskId: input.task.id,
    }
  }
  const title = input.hideDetails
    ? translate(input.lang, 'assistant.suggest.runFailedTitleHidden')
    : translate(input.lang, 'assistant.suggest.runFailedTitle', { title: titleName })
  const reply = input.hideDetails
    ? translate(input.lang, 'assistant.suggest.runFailedReplyHidden')
    : translate(input.lang, 'assistant.suggest.runFailedReply', {
        title: titleName,
        detail: detail || '?',
      })
  return {
    id: `run:failed:${input.task.id}`,
    kind: 'failed',
    title,
    detail: reply,
    reply,
    actions: [{ kind: 'open_uri', uri }],
    taskId: input.task.id,
  }
}

const NOTIFICATION_KIND: Record<AssistantSuggestionKind, NotificationKind> = {
  due: 'due',
  done: 'done',
  failed: 'failed',
}

/** Settings opt-in + the shared notification gate (switch, quiet hours, hide-details is copy). */
export function suggestionAllowed(
  prefs: NotificationPrefs,
  settings: Pick<AssistantSettings, 'proactive'>,
  kind: AssistantSuggestionKind,
  at: Date = new Date(),
): boolean {
  if (!settings.proactive) return false
  return notificationAllowed(prefs, NOTIFICATION_KIND[kind], at)
}

export const SUGGESTION_COOLDOWN_MS = 30 * 60 * 1000

/** A suggestion key cannot be offered again until its cooldown has elapsed. */
export function shouldOfferSuggestion(input: {
  key: string
  lastAt?: number | null
  now: number
  cooldownMs?: number
}): boolean {
  if (!input.key) return false
  if (input.lastAt === undefined || input.lastAt === null) return true
  const cooldown = input.cooldownMs ?? SUGGESTION_COOLDOWN_MS
  return input.now - input.lastAt >= cooldown
}
