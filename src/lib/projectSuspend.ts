// Stage 28 — the page's side of the idle-project check.
//
// The backend answers one question per project (`git log -1`); the rules live
// in shared/suspend.ts. This module just wires the two and dispatches the
// result, so a suspension is an ordinary entity update: one save, normal merge,
// exported to disk like any other change.
import { store } from '@/store'
import { entitiesActions } from '@/store/librarySlice'
import { selectLibrary } from '@/store/selectors'
import { planSuspend, projectsToInspect } from '@/shared/suspend'
import { call, isDesktop } from './bridge'

export interface SuspendOutcome {
  suspended: number
  resumed: number
  error: string | null
}

const NONE: SuspendOutcome = { suspended: 0, resumed: 0, error: null }

/** Ask git for the last commit of every project the check can act on. */
export async function evaluateSuspend(now = new Date().toISOString()): Promise<SuspendOutcome> {
  if (!isDesktop) return NONE
  const library = selectLibrary(store.getState())
  const repos = projectsToInspect(library)
  if (repos.length === 0) return NONE
  try {
    const result = await call<{ commits: Record<string, string | null> }>('project:activity', { repos })
    const plan = planSuspend(library, result?.commits ?? {}, now)
    for (const item of plan.suspend) {
      store.dispatch(
        entitiesActions.projectUpdated({
          id: item.id,
          patch: { suspendedAt: now, suspendedBy: 'auto' },
        }),
      )
    }
    for (const item of plan.resume) {
      store.dispatch(
        entitiesActions.projectUpdated({
          id: item.id,
          patch: { suspendedAt: null, suspendedBy: null },
        }),
      )
    }
    return { suspended: plan.suspend.length, resumed: plan.resume.length, error: null }
  } catch (error) {
    return { ...NONE, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Manual suspend / resume — what the sidebar menu and the project page call. */
export function setProjectSuspended(projectId: string, suspended: boolean): void {
  store.dispatch(
    entitiesActions.projectUpdated({
      id: projectId,
      patch: suspended
        ? { suspendedAt: new Date().toISOString(), suspendedBy: 'manual' }
        : { suspendedAt: null, suspendedBy: null },
    }),
  )
}
