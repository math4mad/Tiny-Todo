import { describe, expect, it } from 'vitest'
import {
  buildDueSuggestion,
  buildRunSuggestion,
  shouldOfferSuggestion,
  suggestionAllowed,
} from '../src/shared/proactive'
import { DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs } from '../src/shared/notifications'
import type { Task } from '../src/shared/types'

const T = '2026-12-17T03:00:00.000Z'

function task(patch: Partial<Task> & { id: string }): Task {
  return {
    title: patch.id,
    notes: '',
    status: 'open',
    stage: 'todo',
    projectId: null,
    tagIds: [],
    when: null,
    deadline: null,
    priority: 1,
    order: 1,
    createdAt: T,
    updatedAt: T,
    deletedAt: null,
    ...patch,
  } as Task
}

const pending = (patch: Partial<NotificationPrefs> = {}): NotificationPrefs => ({
  ...DEFAULT_NOTIFICATION_PREFS,
  ...patch,
  kinds: { ...DEFAULT_NOTIFICATION_PREFS.kinds, ...patch.kinds },
  quiet: { ...DEFAULT_NOTIFICATION_PREFS.quiet, ...patch.quiet },
})

describe('P2-3 due suggestion', () => {
  const tasks = [
    task({ id: 'overdue', title: 'Overdue report', when: '2026-12-15' }),
    task({ id: 'today', title: 'Today call', when: '2026-12-17' }),
    task({ id: 'tomorrow', title: 'Tomorrow plan', when: '2026-12-18' }),
    task({ id: 'someday', title: 'Someday idea', when: 'someday' }),
    task({ id: 'done', title: 'Done thing', when: '2026-12-16', status: 'completed', stage: 'done' }),
    task({ id: 'deleted', title: 'Gone', when: '2026-12-16', deletedAt: T }),
    task({ id: 'deadline', title: 'Filing deadline', deadline: '2026-12-16' }),
  ]

  it('collects overdue and today tasks only, capped and ordered', () => {
    const suggestion = buildDueSuggestion({
      tasks,
      today: '2026-12-17',
      tomorrow: '2026-12-18',
      lang: 'en',
      hideDetails: false,
      limit: 3,
    })
    expect(suggestion).not.toBeNull()
    expect(suggestion!.id).toBe('due:2026-12-17')
    expect(suggestion!.actions).toHaveLength(3)
    expect(suggestion!.actions.every((action) => action.kind === 'update_task')).toBe(true)
    expect(suggestion!.actions.map((action) => (action.kind === 'update_task' ? action.patch.when : null))).toEqual([
      '2026-12-18',
      '2026-12-18',
      '2026-12-18',
    ])
    expect(suggestion!.title).toContain('3')
  })

  it('returns null when nothing is due', () => {
    expect(
      buildDueSuggestion({
        tasks: [task({ id: 'future', when: '2026-12-20' })],
        today: '2026-12-17',
        tomorrow: '2026-12-18',
        lang: 'en',
        hideDetails: false,
      }),
    ).toBeNull()
  })

  it('hides task titles when hide-details is on', () => {
    const suggestion = buildDueSuggestion({
      tasks: [task({ id: 'secret', title: 'Payroll layoff', when: '2026-12-16' })],
      today: '2026-12-17',
      tomorrow: '2026-12-18',
      lang: 'en',
      hideDetails: true,
    })
    expect(suggestion).not.toBeNull()
    expect(suggestion!.title).not.toContain('Payroll')
    expect(suggestion!.detail).not.toContain('Payroll')
  })
})

describe('P2-3 run suggestion', () => {
  const project = { id: 'proj_1', key: 'tinytodo' }

  it('done opens the card and keeps the title when details are allowed', () => {
    const suggestion = buildRunSuggestion({
      kind: 'done',
      task: { id: 'task_1', title: 'Ship release' },
      project,
      lang: 'en',
      hideDetails: false,
    })
    expect(suggestion.title).toContain('Ship release')
    expect(suggestion.actions).toEqual([
      { kind: 'open_uri', uri: 'tiny-todo://projects/tinytodo/tasks/task_1' },
    ])
  })

  it('failed hides the title and error detail when hide-details is on', () => {
    const suggestion = buildRunSuggestion({
      kind: 'failed',
      task: { id: 'task_1', title: 'Payroll secret' },
      project,
      error: 'TURN_FAILED token=abc',
      lang: 'en',
      hideDetails: true,
    })
    expect(suggestion.title).not.toContain('Payroll')
    expect(suggestion.detail).not.toContain('Payroll')
    expect(suggestion.detail).not.toContain('TURN_FAILED')
    expect(suggestion.reply).not.toContain('token=abc')
  })
})

describe('P2-3 gates and cooldown', () => {
  const noon = new Date(2026, 11, 17, 12, 0)
  const night = new Date(2026, 11, 17, 23, 30)

  it('is opt-in regardless of notification switches', () => {
    const prefs = pending()
    expect(suggestionAllowed(prefs, { proactive: false }, 'due', noon)).toBe(false)
    expect(suggestionAllowed(prefs, { proactive: true }, 'due', noon)).toBe(true)
  })

  it('respects quiet hours for due/done but not failures', () => {
    const prefs = pending({ quiet: { enabled: true, start: '22:00', end: '08:00' } })
    expect(suggestionAllowed(prefs, { proactive: true }, 'due', night)).toBe(false)
    expect(suggestionAllowed(prefs, { proactive: true }, 'done', night)).toBe(false)
    expect(suggestionAllowed(prefs, { proactive: true }, 'failed', night)).toBe(true)
  })

  it('respects each kind switch', () => {
    const prefs = pending({ kinds: { due: false as boolean } })
    expect(suggestionAllowed(prefs, { proactive: true }, 'due', noon)).toBe(false)
    expect(suggestionAllowed(prefs, { proactive: true }, 'done', noon)).toBe(true)
  })

  it('dedupes within the cooldown window', () => {
    expect(shouldOfferSuggestion({ key: 'due:2026-12-17', now: 1000 })).toBe(true)
    expect(shouldOfferSuggestion({ key: 'due:2026-12-17', lastAt: 1000, now: 1000 + 60_000 })).toBe(false)
    expect(shouldOfferSuggestion({ key: 'due:2026-12-17', lastAt: 1000, now: 1000 + 31 * 60_000 })).toBe(true)
    expect(shouldOfferSuggestion({ key: '', now: 1000 })).toBe(false)
  })
})
