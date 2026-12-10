import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  SUSPEND_WINDOWS,
  lastActivity,
  normalizeSuspendDays,
  planSuspend,
  projectsToInspect,
  suspendReason,
} from '../src/shared/suspend'
import type { Library, Project } from '../src/shared/types'

const NOW = '2026-12-10T00:00:00.000Z'
const daysAgo = (n: number) => new Date(Date.parse(NOW) - n * 86_400_000).toISOString()

const project = (overrides: Partial<Project> = {}): Project => ({
  id: 'proj_1',
  key: 'tinytodo',
  title: 'TinyTodo',
  notes: '',
  areaId: null,
  color: '#6d5efc',
  icon: 'list',
  repo: { kind: 'local', target: '/Users/me/Programming/Tiny-Todo' },
  suspendAfterDays: null,
  suspendedAt: null,
  suspendedBy: null,
  order: 1,
  createdAt: daysAgo(400),
  updatedAt: daysAgo(400),
  completedAt: null,
  deletedAt: null,
  ...overrides,
})

const library = (projects: Project[], tasks: unknown[] = []): Library =>
  normalizeLibrary({ version: 12, projects, tasks, areas: [], tags: [] })

const task = (id: string, projectId: string, updatedAt: string) => ({
  id,
  title: id,
  notes: '',
  status: 'open',
  stage: 'todo',
  projectId,
  tagIds: [],
  when: null,
  deadline: null,
  priority: 0,
  checklist: [],
  repeat: null,
  order: 0,
  commit: '',
  machine: '',
  model: '',
  createdAt: updatedAt,
  updatedAt,
  completedAt: null,
  deletedAt: null,
})

describe('normalizeSuspendDays', () => {
  it('keeps positive numbers rounded', () => {
    expect(normalizeSuspendDays(7)).toBe(7)
    expect(normalizeSuspendDays('14')).toBe(14)
    expect(normalizeSuspendDays(30.4)).toBe(30)
  })

  it('treats zero, negatives and junk as off', () => {
    expect(normalizeSuspendDays(null)).toBeNull()
    expect(normalizeSuspendDays(0)).toBeNull()
    expect(normalizeSuspendDays(-3)).toBeNull()
    expect(normalizeSuspendDays('later')).toBeNull()
  })

  it('has the windows the dialog offers', () => {
    expect([...SUSPEND_WINDOWS]).toEqual([7, 14, 30])
  })
})

describe('lastActivity', () => {
  it('prefers the newest of commit, task and creation', () => {
    const p = project({ createdAt: daysAgo(100) })
    expect(lastActivity(p, { proj_1: daysAgo(3) }, daysAgo(40))).toBe(Date.parse(daysAgo(3)))
    expect(lastActivity(p, { proj_1: daysAgo(40) }, daysAgo(2))).toBe(Date.parse(daysAgo(2)))
    expect(lastActivity(p, {}, null)).toBe(Date.parse(daysAgo(100)))
  })
})

describe('planSuspend', () => {
  it('suspends a project whose last commit is older than the window', () => {
    const plan = planSuspend(library([project({ suspendAfterDays: 7 })]), { proj_1: daysAgo(9) }, NOW)
    expect(plan.suspend).toEqual([{ id: 'proj_1', key: 'tinytodo', reason: 'auto' }])
    expect(plan.resume).toEqual([])
  })

  it('leaves a project alone inside the window', () => {
    const plan = planSuspend(library([project({ suspendAfterDays: 7 })]), { proj_1: daysAgo(6) }, NOW)
    expect(plan.suspend).toEqual([])
  })

  it('does nothing when the check is off', () => {
    const plan = planSuspend(library([project({ suspendAfterDays: null })]), { proj_1: daysAgo(999) }, NOW)
    expect(plan.suspend).toEqual([])
  })

  it('keeps a project awake while its board is moving', () => {
    const lib = library([project({ suspendAfterDays: 7 })], [task('t1', 'proj_1', daysAgo(1))])
    expect(planSuspend(lib, { proj_1: daysAgo(90) }, NOW).suspend).toEqual([])
  })

  it('wakes an auto-suspended project when a commit lands after it slept', () => {
    const suspended = project({ suspendedAt: daysAgo(20), suspendedBy: 'auto', suspendAfterDays: 7 })
    const plan = planSuspend(library([suspended]), { proj_1: daysAgo(2) }, NOW)
    expect(plan.suspend).toEqual([])
    expect(plan.resume).toEqual([{ id: 'proj_1', key: 'tinytodo' }])
  })

  it('never wakes a manual suspension by itself', () => {
    const manual = project({ suspendedAt: daysAgo(20), suspendedBy: 'manual', suspendAfterDays: 7 })
    const plan = planSuspend(library([manual]), { proj_1: daysAgo(1) }, NOW)
    expect(plan.suspend).toEqual([])
    expect(plan.resume).toEqual([])
  })

  it('ignores deleted projects', () => {
    const gone = project({ suspendAfterDays: 7, deletedAt: daysAgo(1) })
    expect(planSuspend(library([gone]), { proj_1: daysAgo(30) }, NOW).suspend).toEqual([])
  })
})

describe('projectsToInspect', () => {
  it('asks only about local repos with a window or an automatic sleep', () => {
    const lib = library([
      project({ id: 'a', repo: { kind: 'local', target: '/a' }, suspendAfterDays: 7 }),
      project({ id: 'b', repo: { kind: 'local', target: '/b' }, suspendAfterDays: null }),
      project({ id: 'c', repo: { kind: 'remote', target: 'https://x/y.git' }, suspendAfterDays: 7 }),
      project({
        id: 'd',
        repo: { kind: 'local', target: '/d' },
        suspendedAt: daysAgo(3),
        suspendedBy: 'auto',
      }),
      project({ id: 'e', repo: null, suspendAfterDays: 7 }),
    ])
    expect(projectsToInspect(lib).map((item) => item.id)).toEqual(['a', 'd'])
  })
})

describe('suspendReason', () => {
  it('is null while awake and a day count once asleep', () => {
    expect(suspendReason(project(), NOW)).toBeNull()
    expect(suspendReason(project({ suspendedAt: daysAgo(0) }), NOW)).toBe('today')
    expect(suspendReason(project({ suspendedAt: daysAgo(5) }), NOW)).toBe('5d')
  })
})
