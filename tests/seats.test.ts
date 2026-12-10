import { describe, expect, it } from 'vitest'
import {
  isSeatId,
  normalizeAttached,
  normalizeProjectPolicies,
  policyFor,
  seatStatus,
  seatUsable,
  type SeatProbe,
} from '../src/shared/seats'

const seat = (overrides: Partial<SeatProbe> = {}): SeatProbe => ({
  id: 'pi',
  label: 'pi',
  installed: true,
  version: '1.8.0',
  loggedIn: true,
  running: false,
  binary: '/Users/me/.pi/agent/bin/pi',
  error: null,
  ...overrides,
})

describe('isSeatId', () => {
  it('accepts the two seats and nothing else', () => {
    expect(isSeatId('pi')).toBe(true)
    expect(isSeatId('opencode')).toBe(true)
    expect(isSeatId('trae')).toBe(false)
    expect(isSeatId(null)).toBe(false)
  })
})

describe('normalizeAttached', () => {
  it('keeps known seat ids, drops duplicates and junk', () => {
    expect(
      normalizeAttached({
        proj_1: ['pi', 'pi', 'trae', 3],
        proj_2: ['opencode', 'pi'],
        proj_3: [],
        proj_4: 'pi',
      }),
    ).toEqual({ proj_1: ['pi'], proj_2: ['opencode', 'pi'] })
  })

  it('survives anything the store might hold', () => {
    expect(normalizeAttached(null)).toEqual({})
    expect(normalizeAttached('x')).toEqual({})
    expect(normalizeAttached([1, 2])).toEqual({})
  })
})

describe('seatStatus', () => {
  it('reports running, missing, needs-login and ready', () => {
    expect(seatStatus(seat({ running: true }))).toBe('running')
    expect(seatStatus(seat({ installed: false }))).toBe('missing')
    expect(seatStatus(seat({ loggedIn: false }))).toBe('login')
    expect(seatStatus(seat({ loggedIn: null }))).toBe('ready')
    expect(seatStatus(seat())).toBe('ready')
  })
})

describe('seatUsable', () => {
  it('only needs the binary to be installed', () => {
    expect(seatUsable(seat())).toBe(true)
    expect(seatUsable(seat({ loggedIn: false }))).toBe(true)
    expect(seatUsable(seat({ installed: false }))).toBe(false)
    expect(seatUsable(undefined)).toBe(false)
  })
})

describe('policyFor', () => {
  it('prefers the project override, then the global, then confirm', () => {
    const global = { pi: 'read' as const }
    const project = { proj_1: { pi: 'trust' as const } }
    expect(policyFor('pi', global, project, 'proj_1')).toBe('trust')
    expect(policyFor('pi', global, project, 'proj_2')).toBe('read')
    expect(policyFor('pi', global, project, null)).toBe('read')
    expect(policyFor('opencode', {}, {}, 'proj_1')).toBe('confirm')
    expect(policyFor('opencode', {}, undefined, 'proj_1')).toBe('confirm')
  })
})

describe('normalizeProjectPolicies', () => {
  it('keeps known projects / seats / policies only', () => {
    expect(
      normalizeProjectPolicies({
        proj_1: { pi: 'trust', opencode: 'read' },
        proj_2: { pi: 'nonsense' },
        proj_3: { trae: 'trust' },
        proj_4: 'pi',
      }),
    ).toEqual({ proj_1: { pi: 'trust', opencode: 'read' } })
  })

  it('survives junk', () => {
    expect(normalizeProjectPolicies(null)).toEqual({})
    expect(normalizeProjectPolicies('x')).toEqual({})
  })
})
