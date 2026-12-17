/**
 * P1-6 — desktop notifications, split by what they ask of you.
 *
 * Three kinds, each with its own switch, because they are not equally urgent:
 *
 *   done     an agent finished a card — nice to know, fine to skip
 *   failed   a run died — the one thing that must not be missed
 *   confirm  a run is blocked on a human answer — late help is no help
 *
 * Two gates sit in front of all three: quiet hours (夜间免打扰) and a
 * "hide details" privacy mode that keeps task / project titles off the lock
 * screen. The rules live here as pure functions so the settings panel, the
 * notifier and the tests all agree on them.
 */
import { translate, type Lang } from '../i18n/translations'

export type NotificationKind = 'done' | 'failed' | 'confirm' | 'due'

/** Render order for the settings switches. */
export const NOTIFICATION_KINDS: NotificationKind[] = ['done', 'failed', 'confirm', 'due']

/** `'22:00'` … `'08:00'`; minutes since midnight for comparisons. */
export interface QuietHours {
  enabled: boolean
  start: string
  end: string
}

export interface NotificationPrefs {
  kinds: Record<NotificationKind, boolean>
  /** 免打扰时段：默认关闭，开启后按 `start` / `end` 判断（可跨午夜）。 */
  quiet: QuietHours
  /** 隐藏详情：通知里不出现任务 / 项目标题与错误细节。默认关闭。 */
  hideDetails: boolean
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  kinds: { done: true, failed: true, confirm: true, due: true },
  quiet: { enabled: false, start: '22:00', end: '08:00' },
  hideDetails: false,
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/

export function isClock(value: unknown): value is string {
  return typeof value === 'string' && CLOCK.test(value)
}

/** Settings arrive from storage (or an older build): keep only known shapes. */
export function normalizeNotificationPrefs(raw: unknown): NotificationPrefs {
  const base = DEFAULT_NOTIFICATION_PREFS
  if (!raw || typeof raw !== 'object') return base
  const input = raw as {
    kinds?: Partial<Record<NotificationKind, unknown>>
    quiet?: Partial<Record<keyof QuietHours, unknown>>
    hideDetails?: unknown
  }
  const kinds = { ...base.kinds }
  for (const kind of NOTIFICATION_KINDS) {
    const value = input.kinds?.[kind]
    if (typeof value === 'boolean') kinds[kind] = value
  }
  const quiet = { ...base.quiet }
  if (typeof input.quiet?.enabled === 'boolean') quiet.enabled = input.quiet.enabled
  if (isClock(input.quiet?.start)) quiet.start = input.quiet.start
  if (isClock(input.quiet?.end)) quiet.end = input.quiet.end
  return {
    kinds,
    quiet,
    hideDetails: typeof input.hideDetails === 'boolean' ? input.hideDetails : base.hideDetails,
  }
}

/** `'08:30'` → `510`; `null` for anything that is not a `HH:MM` clock. */
export function minutesOfDay(clock: string): number | null {
  if (!isClock(clock)) return null
  const [hours, minutes] = clock.split(':').map(Number)
  return hours * 60 + minutes
}

/**
 * Is `at` inside the quiet window? A window like 22:00 → 08:00 wraps around
 * midnight; equal ends mean "all day", not "zero minutes" — the user asking
 * for silence around the clock should get silence.
 */
export function inQuietHours(quiet: QuietHours, at: Date): boolean {
  if (!quiet.enabled) return false
  const start = minutesOfDay(quiet.start)
  const end = minutesOfDay(quiet.end)
  if (start === null || end === null) return false
  if (start === end) return true
  const now = at.getHours() * 60 + at.getMinutes()
  return start < end ? now >= start && now < end : now >= start || now < end
}

/**
 * The single gate every notification passes through.
 *
 * Quiet hours silence "done" and "confirm" but never "failed": the promise of
 * the night window is "don't interrupt me", not "hide a broken run until
 * morning". A kind the user switched off stays off, quiet hours or not.
 */
export function notificationAllowed(
  prefs: NotificationPrefs,
  kind: NotificationKind,
  at: Date = new Date(),
): boolean {
  if (!prefs.kinds[kind]) return false
  if (kind === 'failed') return true
  return !inQuietHours(prefs.quiet, at)
}

export interface NotificationSubject {
  taskTitle: string
  projectTitle?: string | null
  /** short reason: an error code, the tool waiting for approval … */
  detail?: string | null
}

export interface NotificationCopy {
  title: string
  body: string
}

/**
 * Title + body for the native notification.
 *
 * With `hideDetails` the body says nothing about the card at all: a lock screen
 * is a public place, and "Fix the payroll import" is not something to publish
 * there. The category title still says *why* the notification exists.
 */
export function notificationCopy(
  kind: NotificationKind,
  subject: NotificationSubject,
  hideDetails: boolean,
  lang: Lang,
): NotificationCopy {
  const title = translate(lang, `notify.kind.${kind}` as const)
  if (hideDetails) {
    return { title, body: translate(lang, 'notify.body.hidden') }
  }
  const task = subject.taskTitle.trim()
  const project = subject.projectTitle?.trim() ?? ''
  const base = project
    ? translate(lang, 'notify.subject', { task, project })
    : task
  if (kind === 'done' || kind === 'due') return { title, body: base }
  const detail = subject.detail?.trim() ?? ''
  return {
    title,
    body: detail ? translate(lang, `notify.body.${kind}` as const, { subject: base, detail }) : base,
  }
}
