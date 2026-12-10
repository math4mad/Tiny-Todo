// Stage 28 — putting idle projects to sleep.
//
// A project that has not seen a commit for a while is not gone, it is dormant:
// the board keeps its tasks, but nothing reads its folder. “Dormant” is a state
// on the project (`suspendedAt`), not a separate list, so a suspended project
// still has its key, links and history — it just stops costing scans.
//
// This module holds the rules and is pure, so the decision is unit-tested
// without a filesystem or a clock:
//
//   activity = newest of (last commit, newest task edit, createdAt)
//   suspend  = suspendAfterDays set, activity older than that, not suspended
//   resume   = auto-suspended and a commit landed after it went to sleep
import type { Library, Project } from './types'

/** The windows Settings and the project dialog offer, in days. */
export const SUSPEND_WINDOWS = [7, 14, 30] as const

const DAY = 86_400_000

function time(iso: string | null | undefined): number {
  if (!iso) return 0
  const parsed = Date.parse(iso)
  return Number.isNaN(parsed) ? 0 : parsed
}

/** `null` / `0` / junk = never; a positive number = that many days. */
export function normalizeSuspendDays(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null
  return Math.round(n)
}

export function isSuspended(project: Project): boolean {
  return Boolean(project.suspendedAt)
}

/**
 * The newest evidence that the project is alive.
 *
 * A commit is the strongest signal (“没有进行开发提交” is the requirement), then
 * the newest task edit — a project whose board is still moving should not fall
 * asleep under the user's hands — then the project's own creation time.
 */
export function lastActivity(
  project: Project,
  commits: Record<string, string | null>,
  newestTaskAt?: string | null,
): number {
  return Math.max(time(commits[project.id]), time(newestTaskAt), time(project.createdAt))
}

function newestTaskFor(library: Library, projectId: string): string | null {
  let newest: string | null = null
  for (const task of library.tasks) {
    if (task.deletedAt || task.projectId !== projectId) continue
    if (!newest || time(task.updatedAt) > time(newest)) newest = task.updatedAt
  }
  return newest
}

export interface SuspendPlan {
  /** projects to put to sleep now */
  suspend: { id: string; key: string; reason: 'auto' }[]
  /** auto-suspended projects that showed sign of life again */
  resume: { id: string; key: string }[]
}

/**
 * Decide what the inactivity check should change.
 *
 * Manual suspensions are never touched: the user said “asleep”, so only the
 * user wakes it. Automatic ones resume by themselves once a commit lands after
 * `suspendedAt` — otherwise a one-hour fix would stay hidden behind a resume
 * click forever.
 */
export function planSuspend(
  library: Library,
  commits: Record<string, string | null>,
  now: string,
): SuspendPlan {
  const plan: SuspendPlan = { suspend: [], resume: [] }
  const nowMs = time(now)

  for (const project of library.projects) {
    if (project.deletedAt) continue
    const newestTaskAt = newestTaskFor(library, project.id)
    const activity = lastActivity(project, commits, newestTaskAt)

    if (project.suspendedAt) {
      if (project.suspendedBy === 'auto' && activity > time(project.suspendedAt)) {
        plan.resume.push({ id: project.id, key: project.key })
      }
      continue
    }

    const window = normalizeSuspendDays(project.suspendAfterDays)
    if (!window) continue
    if (!activity) continue
    if (nowMs - activity < window * DAY) continue
    plan.suspend.push({ id: project.id, key: project.key, reason: 'auto' })
  }

  return plan
}

/** What the project page shows instead of its documents while asleep. */
export function suspendReason(project: Project, now: string): string | null {
  if (!project.suspendedAt) return null
  const days = Math.floor((time(now) - time(project.suspendedAt)) / DAY)
  if (days < 1) return 'today'
  return `${days}d`
}

/** Projects to ask the backend about: only those the check can act on. */
export function projectsToInspect(library: Library): { id: string; target: string }[] {
  return library.projects
    .filter(
      (project) =>
        !project.deletedAt &&
        ((project.repo?.kind === 'local' && Boolean(project.suspendAfterDays)) ||
          project.suspendedBy === 'auto'),
    )
    .map((project) => ({ id: project.id, target: project.repo?.kind === 'local' ? project.repo.target : '' }))
    .filter((item) => item.target.length > 0)
}
