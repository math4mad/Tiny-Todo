// Stage 81 — M5 plan ledger: conceptual plan vs executed evidence + divergence map.
//
// Derived read model only: no new table. Divergence acceptance is a durable
// ResolutionRecord(kind: 'divergence-accepted', note: <divergence id>).
import type { Library, ResolutionRecord } from './types'
import { hasRunEvidence } from './types'
import { latestRunForTask } from './rubric'
import { splitAcceptance } from './review'
import { resolutionsForTask } from './resolutions'

export interface PlanStep {
  id: string
  title: string
  required: boolean
  done: boolean
}

export interface PlanExecutedSummary {
  runs: number
  commands: number
  failedCommands: number
  tests: string | null
  diff: string | null
  commits: string[]
  resolutions: number
  interventions: number
}

export type PlanDivergenceKind =
  | 'unmet-required'
  | 'missing-evidence'
  | 'checklist-changed'
  | 'failed-run-retry'
  | 'commit-without-evidence'

export interface PlanDivergence {
  id: string
  kind: PlanDivergenceKind
  title: string
  detail: string
  /** The concrete trigger / constraint that caused the divergence. */
  trigger: string
  resolved: boolean
  resolution: ResolutionRecord | null
}

export interface PlanLedger {
  taskId: string
  projectId: string | null
  proposalId: string | null
  conceptual: PlanStep[]
  executed: PlanExecutedSummary
  divergences: PlanDivergence[]
  interventions: ResolutionRecord[]
}

function taskLedgerRuns(library: Library, taskId: string) {
  return library.agentRuns
    .filter((run) => !run.deletedAt && run.taskId === taskId)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id))
}

function testsText(tests: { passed: number | null; total: number | null; failed: number | null } | null | undefined): string | null {
  if (!tests) return null
  const failed = tests.failed ?? 0
  return `${tests.passed ?? '?'}/${tests.total ?? '?'}${failed > 0 ? ` (${failed} failed)` : ''}`
}

function diffText(diff: { files: number; insertions: number; deletions: number } | null | undefined): string | null {
  if (!diff) return null
  return `${diff.files}f +${diff.insertions}/-${diff.deletions}`
}

/** Build the plan-vs-execution ledger for one task. Returns null if missing/deleted. */
export function buildTaskPlanLedger(library: Library, taskId: string): PlanLedger | null {
  const task = library.tasks.find((item) => item.id === taskId && !item.deletedAt)
  if (!task) return null

  const runs = taskLedgerRuns(library, taskId)
  const latest = latestRunForTask(library.agentRuns, taskId)
  const verification = latest && hasRunEvidence(latest) ? latest.verification : null
  const resolutions = resolutionsForTask(library.resolutions, taskId)
  const accepted = new Map<string, ResolutionRecord>()
  for (const record of resolutions) {
    if (record.kind === 'divergence-accepted') accepted.set(record.note.trim(), record)
  }
  const interventions = resolutions.filter((record) => record.kind === 'human-intervention')
  const acceptance = splitAcceptance(task.checklist)
  const conceptual: PlanStep[] = task.checklist.map((item) => ({
    id: item.id,
    title: item.title,
    required: item.required === true,
    done: item.done,
  }))
  const executed: PlanExecutedSummary = {
    runs: runs.length,
    commands: verification?.commands.length ?? 0,
    failedCommands:
      verification?.commands.filter(
        (command) => command.exitCode !== null && command.exitCode !== 0,
      ).length ?? 0,
    tests: testsText(verification?.tests),
    diff: diffText(verification?.diff),
    commits: task.commit.trim() ? [task.commit.trim()] : [],
    resolutions: resolutions.length,
    interventions: interventions.length,
  }

  const divergences: PlanDivergence[] = []
  const push = (
    id: string,
    kind: PlanDivergenceKind,
    title: string,
    detail: string,
    trigger: string,
    resolvedByEvidence = false,
  ) => {
    const record = accepted.get(id) ?? null
    divergences.push({
      id,
      kind,
      title,
      detail,
      trigger,
      resolved: resolvedByEvidence || Boolean(record),
      resolution: record,
    })
  }

  const unmet = acceptance.required.filter((item) => !item.done)
  if (task.reviewAt && unmet.length > 0) {
    push(
      'unmet-required',
      'unmet-required',
      `${unmet.length} required criteria unmet at hand-in`,
      unmet.map((item) => item.title).join(' · '),
      `reviewAt ${task.reviewAt}`,
    )
  }

  if (latest && !hasRunEvidence(latest)) {
    push(
      'missing-evidence',
      'missing-evidence',
      'Latest run has no verification evidence',
      `run ${latest.id} (${latest.status})`,
      `run ${latest.id}`,
    )
  }

  const snapshotRecord = [...resolutions].reverse().find((record) => record.snapshot)
  const snapshot = snapshotRecord?.snapshot
  if (snapshot) {
    const done = task.checklist.filter((item) => item.done).map((item) => item.id)
    const previous = new Set(snapshot.checklistDone)
    const changed =
      snapshot.checklistTotal !== task.checklist.length ||
      snapshot.checklistDone.length !== done.length ||
      done.some((id) => !previous.has(id))
    if (changed) {
      push(
        'checklist-changed',
        'checklist-changed',
        'Checklist changed after the last decision',
        `${snapshot.checklistDone.length}/${snapshot.checklistTotal} → ${done.length}/${task.checklist.length}`,
        `decision ${snapshotRecord?.id ?? ''}`,
      )
    }
  }

  let failedBeforeSuccess = false
  let sawFailure = false
  for (const run of runs) {
    if (run.status === 'error' || run.status === 'canceled') sawFailure = true
    if (sawFailure && run.status === 'ok') {
      failedBeforeSuccess = true
      break
    }
  }
  if (failedBeforeSuccess) {
    push(
      'failed-run-retry',
      'failed-run-retry',
      'Retried after a failed / canceled run',
      `runs: ${runs.map((run) => run.status).join(' → ')}`,
      runs.map((run) => run.id).filter(Boolean).join(', '),
      true,
    )
  }

  if (task.commit.trim() && !verification) {
    push(
      'commit-without-evidence',
      'commit-without-evidence',
      'Commit recorded without run evidence',
      task.commit.trim(),
      `commit ${task.commit.trim()}`,
    )
  }

  return {
    taskId: task.id,
    projectId: task.projectId,
    proposalId: task.proposalId,
    conceptual,
    executed,
    divergences,
    interventions,
  }
}
