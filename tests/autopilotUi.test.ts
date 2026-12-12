import { describe, expect, it } from 'vitest'
import {
  activityLine,
  dockDropPlan,
  dockPanelClick,
  dockPanelOpen,
  failureForCard,
  handOverProject,
  formatElapsed,
  queuePosition,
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

describe('autopilotUi: dropping a card on the dock', () => {
  it('starts a project that has a binding, refuses one that has none', () => {
    expect(dockDropPlan({ stage: 'todo', hasBinding: true })).toBe('start')
    expect(dockDropPlan({ stage: 'doing', hasBinding: true })).toBe('already')
    expect(dockDropPlan({ stage: 'todo', hasBinding: false })).toBe('refuse')
  })
})

describe('autopilotUi: where a hand-over lands', () => {
  const bound = ['proj_a', 'proj_b']

  it('prefers the running card, then the finished one, then the open project', () => {
    expect(
      handOverProject({ liveProjectId: 'proj_b', bubbleProjectId: 'proj_a', viewProjectId: 'proj_a', bound }),
    ).toBe('proj_b')
    expect(
      handOverProject({ liveProjectId: null, bubbleProjectId: 'proj_a', viewProjectId: 'proj_b', bound }),
    ).toBe('proj_a')
    expect(
      handOverProject({ liveProjectId: null, bubbleProjectId: null, viewProjectId: 'proj_b', bound }),
    ).toBe('proj_b')
  })

  it('refuses to guess when several projects are bound and nothing is open', () => {
    expect(
      handOverProject({ liveProjectId: null, bubbleProjectId: null, viewProjectId: null, bound }),
    ).toBeNull()
    // a project without a binding is never a candidate
    expect(
      handOverProject({ liveProjectId: 'proj_x', bubbleProjectId: null, viewProjectId: null, bound: ['proj_a'] }),
    ).toBe('proj_a')
    // exactly one bound project: no ambiguity
    expect(
      handOverProject({ liveProjectId: null, bubbleProjectId: null, viewProjectId: 'proj_z', bound: ['proj_a'] }),
    ).toBe('proj_a')
  })
})

describe('autopilotUi: dock agent panel', () => {
  const shut = { hovered: false, pinned: false, inputOpen: false, closed: false }

  it('is open for any of hover, pin or input', () => {
    expect(dockPanelOpen(shut)).toBe(false)
    expect(dockPanelOpen({ ...shut, hovered: true })).toBe(true)
    expect(dockPanelOpen({ ...shut, pinned: true })).toBe(true)
    expect(dockPanelOpen({ ...shut, inputOpen: true })).toBe(true)
  })

  it('a click on a hover-opened panel pins it', () => {
    const pinned = dockPanelClick({ ...shut, hovered: true })
    expect(pinned.pinned).toBe(true)
    expect(pinned.closed).toBe(false)
    expect(dockPanelOpen(pinned)).toBe(true)
  })

  it('a click on the pinned panel closes it even with the pointer still on the icon', () => {
    const pinned = { ...shut, hovered: true, pinned: true }
    const closed = dockPanelClick(pinned)
    expect(closed.pinned).toBe(false)
    expect(closed.closed).toBe(true)
    // the pointer is still hovering, but the panel stays shut: the old
    // `pinned = !pinned` re-opened it from hover and looked like a no-op
    expect(dockPanelOpen(closed)).toBe(false)
  })

  it('closing drops the ⌘J input flag so it cannot hold the panel open', () => {
    const closed = dockPanelClick({ ...shut, inputOpen: true, pinned: true })
    expect(closed.inputOpen).toBe(false)
    expect(closed.closed).toBe(true)
    expect(dockPanelOpen(closed)).toBe(false)
  })

  it('reopens on the next click, and hover counts again once the pointer leaves', () => {
    const closed = dockPanelClick({ ...shut, hovered: true, pinned: true })
    const reopened = dockPanelClick(closed)
    expect(reopened.closed).toBe(false)
    expect(reopened.pinned).toBe(true)
    expect(dockPanelOpen(reopened)).toBe(true)

    // mouseleave clears `closed`, so hovering opens it again
    expect(dockPanelOpen({ ...closed, hovered: true, closed: false })).toBe(true)
  })
})
