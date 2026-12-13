/**
 * P1-6 — the single place that hands an agent event to the OS.
 *
 * Everything the app already knows about a run — the card, its project, the
 * error code, the tool that wants permission — arrives here as one call. The
 * gate (per-kind switches, quiet hours, hide-details) lives in
 * `shared/notifications.ts`; this file only reads the store, builds the copy
 * and calls `tiny.notify`.
 *
 * Only agent runs notify. A to-do being completed by hand, a sync, a backup:
 * none of them reach this module, so a library with no agent work stays quiet.
 *
 * The tray badge is *not* touched here: `backend/tray.ts` already keeps the
 * today count in the menu bar, and a notification must not move that number.
 */
import { store } from '@/store'
import { selectLanguage } from '@/store/selectors'
import { isDesktop } from '@/lib/bridge'
import {
  notificationAllowed,
  notificationCopy,
  type NotificationKind,
  type NotificationSubject,
} from '@/shared/notifications'

export interface AgentNotification extends NotificationSubject {
  kind: NotificationKind
  /** the card the event is about; used to replace, not stack, banners */
  taskId?: string
}

/**
 * Notify about one agent event, subject to the user's settings.
 *
 * Returns what happened so a test (or a future caller) can tell "the gate said
 * no" from "the OS refused"; `false` in both cases, `true` once handed over.
 */
export async function notifyAgentEvent(event: AgentNotification): Promise<boolean> {
  const state = store.getState()
  const prefs = state.ui.notifications
  if (!notificationAllowed(prefs, event.kind)) return false

  const lang = selectLanguage(state)
  const { title, body } = notificationCopy(
    event.kind,
    { taskTitle: event.taskTitle, projectTitle: event.projectTitle, detail: event.detail },
    prefs.hideDetails,
    lang,
  )
  if (!isDesktop) return false
  try {
    return await tiny.notify(title, body, {
      // One id per card: a second event replaces the first instead of stacking
      // several banners about the same run.
      id: event.taskId ? `todo:${event.taskId}` : undefined,
      sound: event.kind !== 'done',
    })
  } catch {
    // A missing notification permission must never break the run itself.
    return false
  }
}
