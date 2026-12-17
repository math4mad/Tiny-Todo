import { describe, expect, it } from 'vitest'
import {
  DEFAULT_NOTIFICATION_PREFS,
  inQuietHours,
  minutesOfDay,
  normalizeNotificationPrefs,
  notificationAllowed,
  notificationCopy,
  type NotificationKind,
  type NotificationPrefs,
} from '../src/shared/notifications'

/**
 * P1-6 — notification gating.
 *
 * The rules worth pinning: each kind has its own switch, quiet hours wrap past
 * midnight, failures survive quiet hours, and hide-details must not leak a
 * task or project title into the banner.
 */

type Patch = Partial<Omit<NotificationPrefs, 'kinds' | 'quiet'>> & {
  kinds?: Partial<Record<NotificationKind, boolean>>
  quiet?: Partial<NotificationPrefs['quiet']>
}

const prefs = (patch: Patch = {}): NotificationPrefs => ({
  ...DEFAULT_NOTIFICATION_PREFS,
  ...patch,
  kinds: { ...DEFAULT_NOTIFICATION_PREFS.kinds, ...patch.kinds },
  quiet: { ...DEFAULT_NOTIFICATION_PREFS.quiet, ...patch.quiet },
})

const at = (hours: number, minutes = 0) => new Date(2026, 11, 13, hours, minutes)

describe('notification switches', () => {
  it('lets every kind through by default', () => {
    for (const kind of ['done', 'failed', 'confirm', 'due'] as const) {
      expect(notificationAllowed(DEFAULT_NOTIFICATION_PREFS, kind, at(12))).toBe(true)
    }
  })

  it('switches each kind off independently', () => {
    const onlyFailures = prefs({ kinds: { done: false, confirm: false } })
    expect(notificationAllowed(onlyFailures, 'done', at(12))).toBe(false)
    expect(notificationAllowed(onlyFailures, 'confirm', at(12))).toBe(false)
    expect(notificationAllowed(onlyFailures, 'failed', at(12))).toBe(true)
  })
})

describe('quiet hours', () => {
  const quiet = prefs({ quiet: { enabled: true, start: '22:00', end: '08:00' } })

  it('reads clocks as minutes past midnight', () => {
    expect(minutesOfDay('08:30')).toBe(510)
    expect(minutesOfDay('24:00')).toBeNull()
    expect(minutesOfDay('8:30')).toBeNull()
  })

  it('wraps a window past midnight', () => {
    expect(inQuietHours(quiet.quiet, at(23, 30))).toBe(true)
    expect(inQuietHours(quiet.quiet, at(1))).toBe(true)
    expect(inQuietHours(quiet.quiet, at(7, 59))).toBe(true)
    expect(inQuietHours(quiet.quiet, at(8))).toBe(false)
    expect(inQuietHours(quiet.quiet, at(12))).toBe(false)
  })

  it('treats a same-start-and-end window as all day', () => {
    expect(inQuietHours({ enabled: true, start: '09:00', end: '09:00' }, at(15))).toBe(true)
  })

  it('silences done and confirm but never a failure', () => {
    expect(notificationAllowed(quiet, 'done', at(23))).toBe(false)
    expect(notificationAllowed(quiet, 'confirm', at(2))).toBe(false)
    expect(notificationAllowed(quiet, 'failed', at(2))).toBe(true)
  })

  it('does nothing while the window is switched off', () => {
    const off = prefs({ quiet: { enabled: false, start: '22:00', end: '08:00' } })
    expect(notificationAllowed(off, 'done', at(23))).toBe(true)
  })
})

describe('notification copy', () => {
  const subject = { taskTitle: 'Fix the payroll import', projectTitle: 'Payroll', detail: 'TURN_FAILED' }

  it('names the card and its project', () => {
    const copy = notificationCopy('failed', subject, false, 'en')
    expect(copy.title).toBe('Task failed')
    expect(copy.body).toContain('Fix the payroll import')
    expect(copy.body).toContain('Payroll')
    expect(copy.body).toContain('TURN_FAILED')
  })

  it('keeps titles off the lock screen when details are hidden', () => {
    for (const kind of ['done', 'failed', 'confirm', 'due'] as const) {
      const copy = notificationCopy(kind, subject, true, 'en')
      expect(copy.body).not.toContain('Fix the payroll import')
      expect(copy.body).not.toContain('Payroll')
      expect(copy.body).not.toContain('TURN_FAILED')
      expect(copy.body.length).toBeGreaterThan(0)
      expect(copy.title.length).toBeGreaterThan(0)
    }
  })

  it('speaks the interface language', () => {
    expect(notificationCopy('confirm', subject, false, 'zh').title).toBe('需要你确认')
    expect(notificationCopy('done', subject, true, 'zh').body).toBe('打开 Tiny Todo 查看详情。')
  })
})

describe('normalizeNotificationPrefs', () => {
  it('falls back to defaults for garbage', () => {
    expect(normalizeNotificationPrefs(null)).toEqual(DEFAULT_NOTIFICATION_PREFS)
    expect(normalizeNotificationPrefs('nope')).toEqual(DEFAULT_NOTIFICATION_PREFS)
  })

  it('keeps valid values and drops invalid clocks', () => {
    const merged = normalizeNotificationPrefs({
      kinds: { done: false, failed: 'yes' },
      quiet: { enabled: true, start: '21:15', end: '25:00' },
      hideDetails: true,
    })
    expect(merged.kinds.done).toBe(false)
    expect(merged.kinds.failed).toBe(true)
    expect(merged.quiet.enabled).toBe(true)
    expect(merged.quiet.start).toBe('21:15')
    expect(merged.quiet.end).toBe(DEFAULT_NOTIFICATION_PREFS.quiet.end)
    expect(merged.hideDetails).toBe(true)
  })
})
