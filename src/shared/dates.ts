/** Local-calendar helpers. Day keys are `YYYY-MM-DD` in the user's timezone. */
import { intlLocale, translate, type Lang } from '../i18n/translations'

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

/** `YYYY-MM-DD` and nothing else. Anything else (e.g. a bucket key like
 * `unknown`) must never reach Intl, which throws `Invalid time value`. */
export function isDayKey(key: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && !Number.isNaN(parseDayKey(key).getTime())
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

const formatters = {
  en: {
    weekday: new Intl.DateTimeFormat(intlLocale('en'), { weekday: 'long' }),
    shortWeekday: new Intl.DateTimeFormat(intlLocale('en'), { weekday: 'short' }),
    monthDay: new Intl.DateTimeFormat(intlLocale('en'), { month: 'short', day: 'numeric' }),
    long: new Intl.DateTimeFormat(intlLocale('en'), {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    }),
    dateTime: new Intl.DateTimeFormat(intlLocale('en'), {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }),
  },
  zh: {
    weekday: new Intl.DateTimeFormat(intlLocale('zh'), { weekday: 'long' }),
    shortWeekday: new Intl.DateTimeFormat(intlLocale('zh'), { weekday: 'short' }),
    monthDay: new Intl.DateTimeFormat(intlLocale('zh'), { month: 'short', day: 'numeric' }),
    long: new Intl.DateTimeFormat(intlLocale('zh'), {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    }),
    dateTime: new Intl.DateTimeFormat(intlLocale('zh'), {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }),
  },
} satisfies Record<Lang, unknown>

/** "Today", "Tomorrow", "Mon", "Apr 8" */
export function formatDay(key: string, lang: Lang = 'en'): string {
  if (!isDayKey(key)) return key
  const delta = daysFromToday(key)
  if (delta === 0) return translate(lang, 'date.today')
  if (delta === 1) return translate(lang, 'date.tomorrow')
  if (delta === -1) return translate(lang, 'date.yesterday')
  const format = formatters[lang]
  if (delta > 1 && delta < 7) return format.weekday.format(parseDayKey(key))
  if (delta < -1 && delta > -7) return format.shortWeekday.format(parseDayKey(key))
  return format.monthDay.format(parseDayKey(key))
}

/** "Today", "Tomorrow", or a full localized date. */
export function formatLongDay(key: string, lang: Lang = 'en'): string {
  if (!isDayKey(key)) return key
  const delta = daysFromToday(key)
  if (delta === 0) return translate(lang, 'date.today')
  if (delta === 1) return translate(lang, 'date.tomorrow')
  return formatters[lang].long.format(parseDayKey(key))
}

export function formatDateTime(iso: string, lang: Lang = 'en'): string {
  return formatters[lang].dateTime.format(new Date(iso))
}

/** The weekday + long date header line, localized. */
export function formatFullDate(lang: Lang = 'en'): string {
  return formatters[lang].long.format(new Date())
}
