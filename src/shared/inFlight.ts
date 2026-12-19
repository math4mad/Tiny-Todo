// Stage 80 — M9 read-only in-flight runs (not counted as decisions).
import type { Library, RunProgress } from './types'
import { SEAT_RUN_STALE_MS } from './execution'

export interface InFlightRun {
  runId: string
  taskId: string | null
  taskTitle: string
  projectId: string | null
  projectTitle: string
  startedAt: string
  progress: RunProgress | null
  /** Running past the stale threshold — highlight for inspection, not a decision. */
  stale: boolean
}

/** Running agent runs joined to their card / project, newest first. */
export function collectInFlightRuns(library: Library, now = Date.now()): InFlightRun[] {
  const tasks = new Map(
    library.tasks.filter((task) => !task.deletedAt).map((task) => [task.id, task]),
  )
  const projects = new Map(
    library.projects.filter((project) => !project.deletedAt).map((project) => [project.id, project]),
  )
  const items: InFlightRun[] = []
  for (const run of library.agentRuns) {
    if (run.deletedAt || run.status !== 'running') continue
    const task = run.taskId ? tasks.get(run.taskId) : undefined
    const projectId = run.projectId ?? task?.projectId ?? null
    const project = projectId ? projects.get(projectId) : undefined
    const started = Date.parse(run.startedAt)
    const stale = Number.isFinite(started) && now - started > SEAT_RUN_STALE_MS
    items.push({
      runId: run.id,
      taskId: run.taskId,
      taskTitle: task?.title ?? run.taskId ?? '—',
      projectId,
      projectTitle: project?.title ?? '',
      startedAt: run.startedAt,
      progress: run.progress ?? null,
      stale,
    })
  }
  return items.sort((a, b) => b.startedAt.localeCompare(a.startedAt) || a.runId.localeCompare(b.runId))
}
