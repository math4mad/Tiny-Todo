/** Local-calendar helpers. Day keys are `YYYY-MM-DD` in the user's timezone. */

export function dayKey(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function parseDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

export function addDays(key: string, days: number): string {
  const date = parseDayKey(key)
  date.setDate(date.getDate() + days)
  return dayKey(date)
}

export function addMonths(key: string, months: number): string {
  const date = parseDayKey(key)
  date.setMonth(date.getMonth() + months)
  return dayKey(date)
}

export function addYears(key: string, years: number): string {
  const date = parseDayKey(key)
  date.setFullYear(date.getFullYear() + years)
  return dayKey(date)
}

/** Whole days from today: 0 today, 1 tomorrow, -1 yesterday. */
export function daysFromToday(key: string, now: Date = new Date()): number {
  const a = parseDayKey(key).getTime()
  const b = parseDayKey(dayKey(now)).getTime()
  return Math.round((a - b) / 86_400_000)
}

const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long' })
const shortWeekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const monthDayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const longDateFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
})

/** "Today", "Tomorrow", "Mon", "Apr 8" */
export function formatDay(key: string): string {
  const delta = daysFromToday(key)
  if (delta === 0) return 'Today'
  if (delta === 1) return 'Tomorrow'
  if (delta === -1) return 'Yesterday'
  if (delta > 1 && delta < 7) return weekdayFormat.format(parseDayKey(key))
  if (delta < -1 && delta > -7) return shortWeekdayFormat.format(parseDayKey(key))
  return monthDayFormat.format(parseDayKey(key))
}

/** "Today", "Tomorrow", or a full localized date. */
export function formatLongDay(key: string): string {
  const delta = daysFromToday(key)
  if (delta === 0) return 'Today'
  if (delta === 1) return 'Tomorrow'
  return longDateFormat.format(parseDayKey(key))
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso))
}
