import { describe, expect, it } from 'vitest'
import {
  activityLine,
  failureForCard,
  formatElapsed,
  queuePosition,
  toolLine,
} from '../src/lib/autopilotUi'

describe('autopilotUi: elapsed clock', () => {
  it('renders minutes:seconds, then hours', () => {
    expect(formatElapsed(0)).toBe('0:00')
    expect(formatElapsed(9_000)).toBe('0:09')
    expect(formatElapsed(92_000)).toBe('1:32')
    expect(formatElapsed(600_000)).toBe('10:00')
    expect(formatElapsed(3_600_000)).toBe('1:00:00')
  })

  it('never shows a negative clock after a clock change', () => {
    expect(formatElapsed(-5_000)).toBe('0:00')
  })
})

describe('autopilotUi: activity line', () => {
  it('keeps the last non-empty line, flattened', () => {
    expect(activityLine('first\n\n  second   line \n')).toBe('second line')
  })

  it('cuts long lines and says so', () => {
    const line = activityLine('x'.repeat(200), 20)
    expect(line).toHaveLength(20)
    expect(line.endsWith('…')).toBe(true)
  })

  it('returns an empty string when there is nothing to say', () => {
    expect(activityLine('   \n\n ')).toBe('')
  })

  it('joins a tool name and its summary', () => {
    expect(toolLine('bash', 'node --test')).toBe('bash · node --test')
    expect(toolLine('read', '')).toBe('read')
    expect(toolLine('bash', 'y'.repeat(200)).length).toBeLessThanOrEqual(90)
  })
})

describe('autopilotUi: queue position', () => {
  it('is one-based and null when unknown', () => {
    expect(queuePosition(['a', 'b'], 'b')).toBe(2)
    expect(queuePosition(['a'], 'zzz')).toBeNull()
    expect(queuePosition(undefined, 'a')).toBeNull()
  })
})

describe('autopilotUi: failure line', () => {
  it('shows only on a card still being worked on', () => {
    expect(failureForCard({ stage: 'doing', reviewAt: null, failure: '超时（300 秒没有结束）' })).toBe(
      '超时（300 秒没有结束）',
    )
    expect(failureForCard({ stage: 'doing', reviewAt: '2026-01-01', failure: 'boom' })).toBeNull()
    expect(failureForCard({ stage: 'done', reviewAt: null, failure: 'boom' })).toBeNull()
    expect(failureForCard({ stage: 'doing', reviewAt: null, failure: null })).toBeNull()
  })
})
