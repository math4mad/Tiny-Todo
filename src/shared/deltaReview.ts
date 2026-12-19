// Stage 78 — M2 delta-first review.
//
// Pure read model over existing records: what changed since the last human
// decision (or an explicit baseline)? No schema bump, no full text diffs and
// no log bodies — only counts, ids and timestamps.
import type {
  AgentRun,
  Library,
  ResolutionRecord,
  ResolutionSnapshot,
  RunDiffEvidence,
  RunTestEvidence,
  RunVerification,
} from './types'
import { hasRunEvidence } from './types'
import { gradeTask, latestRunForTask } from './rubric'
import { resolutionsForProposal, resolutionsForTask } from './resolutions'
import { splitAcceptance } from './review'
import { proposalTasks } from './proposals'

export type DeltaChangeKind =
  | 'new-runs'
  | 'new-evidence'
  | 'tests-changed'
  | 'diff-changed'
  | 'grade-changed'
  | 'checklist-changed'
  | 'required-changed'
  | 'commit-changed'
  | 'card-edited'
  | 'proposal-tasks-added'
  | 'proposal-tasks-completed'
  | 'proposal-children-added'

export interface DeltaChange {
  kind: DeltaChangeKind
  count?: number
  from?: string
  to?: string
  runId?: string
}

export interface TaskDelta {
  baselineAt: string | null
  source: 'resolution' | 'explicit' | null
  changes: DeltaChange[]
}

export type ProposalDelta = TaskDelta

const EMPTY_DELTA: TaskDelta = { baselineAt: null, source: null, changes: [] }

interface Baseline {
  baselineAt: string | null
  source: 'resolution' | 'explicit' | null
  record: ResolutionRecord | null
}

function validIso(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function latestAtOrBefore(records: ResolutionRecord[], at: string): ResolutionRecord | null {
  let found: ResolutionRecord | null = null
  for (const record of records) {
    if (record.decidedAt <= at) found = record
  }
  return found
}

function pickBaseline(records: ResolutionRecord[], since?: string | null): Baseline {
  const explicit = validIso(since)
  if (explicit) {
    return {
      baselineAt: explicit,
      source: 'explicit',
      record: latestAtOrBefore(records, explicit),
    }
  }
  const record = records.length > 0 ? records[records.length - 1] : null
  if (!record) return { baselineAt: null, source: null, record: null }
  return { baselineAt: record.decidedAt, source: 'resolution', record }
}

function testsLabel(
  tests: Pick<RunTestEvidence, 'passed' | 'total' | 'failed'> | null | undefined,
): string | null {
  if (!tests) return null
  const failed = tests.failed ?? 0
  return `${tests.passed ?? '?'}/${tests.total ?? '?'}${failed > 0 ? ` (${failed} failed)` : ''}`
}

function snapshotTestsLabel(snapshot: ResolutionSnapshot): string | null {
  if (
    snapshot.testsPassed == null &&
    snapshot.testsTotal == null &&
    snapshot.testsFailed == null
  ) {
    return null
  }
  return `${snapshot.testsPassed ?? '?'}/${snapshot.testsTotal ?? '?'}${
    (snapshot.testsFailed ?? 0) > 0 ? ` (${snapshot.testsFailed} failed)` : ''
  }`
}

function diffLabel(diff: RunDiffEvidence | null | undefined): string | null {
  if (!diff) return null
  return `${diff.files}f +${diff.insertions}/-${diff.deletions}`
}

function snapshotDiffLabel(snapshot: ResolutionSnapshot): string | null {
  if (
    snapshot.diffFiles == null &&
    snapshot.diffInsertions == null &&
    snapshot.diffDeletions == null
  ) {
    return null
  }
  return `${snapshot.diffFiles ?? 0}f +${snapshot.diffInsertions ?? 0}/-${snapshot.diffDeletions ?? 0}`
}

function baseTestsLabel(baseline: Baseline): string | null {
  if (baseline.record?.snapshot) return snapshotTestsLabel(baseline.record.snapshot)
  return testsLabel(baseline.record?.evidence?.tests)
}

function currentTestsLabel(evidence: RunVerification | null): string | null {
  return testsLabel(evidence?.tests)
}

function baseDiffLabel(baseline: Baseline): string | null {
  if (baseline.record?.snapshot) return snapshotDiffLabel(baseline.record.snapshot)
  return diffLabel(baseline.record?.evidence?.diff)
}

function latestEvidence(run: AgentRun | null): RunVerification | null {
  return run && hasRunEvidence(run) ? (run.verification ?? null) : null
}

/**
 * What changed on one task since its last human decision (or an explicit
 * baseline). When the baseline has no snapshot (old records), we fall back to
 * timestamps + grade/evidence comparisons and never fabricate a text diff.
 */
export function buildTaskDelta(
  library: Library,
  taskId: string,
  options: { since?: string | null; requireEvidence?: boolean } = {},
): TaskDelta {
  const task = library.tasks.find((item) => item.id === taskId && !item.deletedAt)
  if (!task) return { ...EMPTY_DELTA, changes: [] }

  const records = resolutionsForTask(library.resolutions, taskId)
  const baseline = pickBaseline(records, options.since)
  const baselineAt = baseline.baselineAt
  if (!baselineAt) return { ...EMPTY_DELTA, changes: [] }

  const changes: DeltaChange[] = []
  const runs = library.agentRuns
    .filter((run) => !run.deletedAt && run.taskId === taskId)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  const latest = latestRunForTask(library.agentRuns, taskId)
  const newRuns = runs.filter((run) => run.startedAt > baselineAt)
  if (newRuns.length > 0) {
    changes.push({
      kind: 'new-runs',
      count: newRuns.length,
      to: latest?.status ?? 'running',
      runId: latest?.id,
    })
  }

  const currentEvidence = latestEvidence(latest)
  const oldEvidence = baseline.record?.evidence ?? null
  if (
    currentEvidence &&
    (!oldEvidence || currentEvidence.recordedAt > oldEvidence.recordedAt)
  ) {
    changes.push({ kind: 'new-evidence', runId: latest?.id })
  }

  if (currentEvidence) {
    const currentTests = currentTestsLabel(currentEvidence)
    const previousTests = baseTestsLabel(baseline)
    if (currentTests && previousTests && currentTests !== previousTests) {
      changes.push({ kind: 'tests-changed', from: previousTests, to: currentTests })
    }
    const currentDiff = diffLabel(currentEvidence.diff)
    const previousDiff = baseDiffLabel(baseline)
    if (currentDiff && previousDiff && currentDiff !== previousDiff) {
      changes.push({ kind: 'diff-changed', from: previousDiff, to: currentDiff })
    }
  }

  const verdict = gradeTask(task, latest, { requireEvidence: options.requireEvidence })
  if (baseline.record?.grade && baseline.record.grade !== verdict.grade) {
    changes.push({ kind: 'grade-changed', from: baseline.record.grade, to: verdict.grade })
  }

  const snapshot = baseline.record?.snapshot
  const acceptance = splitAcceptance(task.checklist)
  const currentDone = task.checklist.filter((item) => item.done).map((item) => item.id)
  if (snapshot) {
    const previousDone = new Set(snapshot.checklistDone)
    const checklistChanged =
      snapshot.checklistTotal !== task.checklist.length ||
      snapshot.checklistDone.length !== currentDone.length ||
      currentDone.some((id) => !previousDone.has(id))
    if (checklistChanged) {
      changes.push({
        kind: 'checklist-changed',
        from: `${snapshot.checklistDone.length}/${snapshot.checklistTotal}`,
        to: `${currentDone.length}/${task.checklist.length}`,
      })
    }
    if (
      snapshot.requiredMet !== acceptance.metRequired ||
      snapshot.requiredTotal !== acceptance.required.length
    ) {
      changes.push({
        kind: 'required-changed',
        from: `${snapshot.requiredMet}/${snapshot.requiredTotal}`,
        to: `${acceptance.metRequired}/${acceptance.required.length}`,
      })
    }
  }

  const commit = task.commit.trim()
  const commitChanged = snapshot
    ? Boolean(commit) && commit !== snapshot.commit
    : Boolean(commit) && Boolean(latest && latest.startedAt > baselineAt)
  if (commitChanged) changes.push({ kind: 'commit-changed', to: commit })

  if (task.updatedAt > baselineAt) changes.push({ kind: 'card-edited' })

  return { baselineAt, source: baseline.source, changes }
}

/** Proposal-level delta: new cards, completed cards and child proposals. */
export function buildProposalDelta(
  library: Library,
  proposalId: string,
  options: { since?: string | null } = {},
): ProposalDelta {
  const proposal = library.proposals.find(
    (item) => item.id === proposalId && !item.deletedAt,
  )
  if (!proposal) return { ...EMPTY_DELTA, changes: [] }

  const records = resolutionsForProposal(library.resolutions, proposalId)
  const baseline = pickBaseline(records, options.since)
  const baselineAt = baseline.baselineAt
  if (!baselineAt) return { ...EMPTY_DELTA, changes: [] }

  const changes: DeltaChange[] = []
  const tasks = proposalTasks(library, proposalId)
  const added = tasks.filter((task) => task.createdAt > baselineAt)
  if (added.length > 0) changes.push({ kind: 'proposal-tasks-added', count: added.length })
  const completed = tasks.filter(
    (task) => Boolean(task.completedAt) && (task.completedAt ?? '') > baselineAt,
  )
  if (completed.length > 0) {
    changes.push({ kind: 'proposal-tasks-completed', count: completed.length })
  }
  const children = library.proposals.filter(
    (item) =>
      !item.deletedAt &&
      item.parentProposalId === proposalId &&
      item.createdAt > baselineAt,
  )
  if (children.length > 0) {
    changes.push({ kind: 'proposal-children-added', count: children.length })
  }

  return { baselineAt, source: baseline.source, changes }
}
