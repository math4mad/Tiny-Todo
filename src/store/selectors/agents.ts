/**
 * Agent-run selectors — the pi runs recorded for task cards and the review panel.
 */
import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from '../index'
import type { AgentRun } from '@/shared/types'
import { selectAgentRuns } from './entities'

export interface RunRow {
  run: AgentRun
  taskTitle: string | null
  projectTitle: string | null
}

export const selectRunRows = createSelector(
  [selectAgentRuns, (state: RootState) => state.entities.tasks.entities, (state: RootState) => state.entities.projects.entities],
  (runs, tasks, projects): RunRow[] =>
    runs.map((run) => ({
      run,
      taskTitle: run.taskId ? (tasks[run.taskId]?.title ?? null) : null,
      projectTitle: run.projectId ? (projects[run.projectId]?.title ?? null) : null,
    })),
)

/** Stage 44 — the newest run per task, so a board card can say why it stopped. */
export const selectLatestRunByTask = createSelector([selectAgentRuns], (runs) => {
  const latest = new Map<string, AgentRun>()
  for (const run of runs) {
    if (!run.taskId) continue
    const current = latest.get(run.taskId)
    if (!current || (run.startedAt ?? '') > (current.startedAt ?? '')) latest.set(run.taskId, run)
  }
  return latest
})

export const selectRunningCount = createSelector([selectAgentRuns], (runs) =>
  runs.filter((run) => run.status === 'running').length,
)
