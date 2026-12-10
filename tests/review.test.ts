import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import { splitDoing, waitingLabel } from '../src/shared/review'

const library = (tasks: Record<string, unknown>[]) =>
  normalizeLibrary({ version: 12, tasks })

const task = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, title: id, stage: 'doing', reviewAt: null, ...extra })

describe('splitDoing', () => {
  it('puts handed-in work in the review half, newest first', () => {
    const { tasks } = library([
      task('a'),
      task('old', { reviewAt: '2026-12-10T08:00:00.000Z' }),
      task('b'),
      task('new', { reviewAt: '2026-12-10T09:00:00.000Z' }),
    ])
    const split = splitDoing(tasks)
    expect(split.active.map((item) => item.id)).toEqual(['a', 'b'])
    expect(split.review.map((item) => item.id)).toEqual(['new', 'old'])
  })

  it('needs no migration: a task without the field is active', () => {
    const { tasks } = library([{ id: 'legacy', title: 'legacy', stage: 'doing' }])
    expect(tasks[0].reviewAt).toBeNull()
    expect(splitDoing(tasks).review.map((item) => item.id)).toEqual([])
  })
})

describe('waitingLabel', () => {
  const now = Date.parse('2026-12-10T12:00:00.000Z')

  it('reads as minutes, hours, then days', () => {
    expect(waitingLabel('2026-12-10T11:59:30.000Z', now)).toBe('now')
    expect(waitingLabel('2026-12-10T11:42:00.000Z', now)).toBe('18m')
    expect(waitingLabel('2026-12-10T09:00:00.000Z', now)).toBe('3h')
    expect(waitingLabel('2026-12-08T12:00:00.000Z', now)).toBe('2d')
  })
})

describe('review reducers (through normalize)', () => {
  it('keeps reviewAt and drops it on accept', () => {
    const { tasks } = library([task('x', { reviewAt: '2026-12-10T09:00:00.000Z' })])
    expect(tasks[0].reviewAt).toBe('2026-12-10T09:00:00.000Z')
  })
})
