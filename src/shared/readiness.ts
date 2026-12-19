// Stage 78 — M1 Readiness Pack.
//
// One decision-ready summary over existing entities: the task/proposal, its
// latest run evidence, acceptance gaps, provenance and last resolution. Pure
// read model — no new table, no copying of log or memo bodies.
import type {
  Library,
  Priority,
  ResolutionRecord,
  RunStatus,
  RunVerification,
  Task,
} from './types'
import { hasRunEvidence } from './types'
import { evidenceCounts, decisionChoices, type DecisionChoice } from './decisions'
import { gradeTask, latestRunForTask, type DoneGrade, type DoneIssue } from './rubric'
import { splitAcceptance } from './review'
import { resolutionsForProposal, resolutionsForTask } from './resolutions'
import { proposalProgress, proposalReadyToClose, proposalTasks } from './proposals'
import { buildProposalDelta, buildTaskDelta, type TaskDelta } from './deltaReview'
import { memoUri, proposalUri, taskUri } from './uri'

export interface ReadinessEvidenceSummary {
  commands: number
  failedCommands: number
  tests: string | null
  diff: string | null
}

export interface ReadinessMemoLink {
  id: string
  title: string
  uri: string
}

export interface ReadinessProvenance {
  runId: string | null
  runStatus: RunStatus | null
  startedAt: string | null
  finishedAt: string | null
  durationMs: number | null
  commit: string
  machine: string
  model: string
  evidenceSource: RunVerification['source'] | null
  recordedAt: string | null
}

export interface TaskReadinessPack {
  kind: 'task'
  taskId: string
  projectId: string | null
  proposalId: string | null
  title: string
  uri: string
  waitingSince: string | null
  priority: Priority
  deadline: string | null
  reviewNote: string
  requireEvidence: boolean
  decisionKind: 'review' | 'run-failed' | null
  choices: DecisionChoice[]
  grade: DoneGrade | null
  canAccept: boolean
  issues: DoneIssue[]
  unmetRequired: number
  evidence: RunVerification | null
  evidenceSummary: ReadinessEvidenceSummary
  provenance: ReadinessProvenance
  lastResolution: ResolutionRecord | null
  openComments: number
  memos: ReadinessMemoLink[]
  links: {
    taskUri: string
    proposalUri: string | null
    diffCommit: string | null
  }
  delta: TaskDelta
}

export interface ProposalReadinessPack {
  kind: 'proposal'
  proposalId: string
  projectId: string
  title: string
  goal: string
  uri: string
  progress: ReturnType<typeof proposalProgress>
  readyToClose: boolean
  waitingSince: string
  packs: TaskReadinessPack[]
  needsReview: number
  failedRuns: number
  unmetRequired: number
  lastResolution: ResolutionRecord | null
  openComments: number
  delta: ReturnType<typeof buildProposalDelta>
  links: {
    proposalUri: string
    tasks: { id: string; title: string; uri: string }[]
  }
}

export interface TaskPackOptions {
  /** 项目策略的验证要求；默认 true（必须有证据）。 */
  requireEvidence?: boolean
  /** 可选：显式基线（否则用最近一次决议时间）。 */
  since?: string | null
}

export interface ProposalPackOptions {
  /** 子卡按项目策略判断是否必须有证据。 */
  requireEvidenceFor?: (task: Task) => boolean
  /** 可选：提案级显式基线。 */
  since?: string | null
}

function liveProject(library: Library, projectId: string | null) {
  if (!projectId) return null
  return library.projects.find((project) => project.id === projectId && !project.deletedAt) ?? null
}

function lastResolution(records: ResolutionRecord[]): ResolutionRecord | null {
  return records.length > 0 ? records[records.length - 1] : null
}

/** One task's decision-ready pack. Returns null for a missing/deleted task. */
export function buildTaskPack(
  library: Library,
  taskId: string,
  options: TaskPackOptions = {},
): TaskReadinessPack | null {
  const task = library.tasks.find((item) => item.id === taskId && !item.deletedAt)
  if (!task) return null

  const project = liveProject(library, task.projectId)
  const requireEvidence = options.requireEvidence !== false
  const run = latestRunForTask(library.agentRuns, taskId)
  const verdict = gradeTask(task, run, { requireEvidence })
  const acceptance = splitAcceptance(task.checklist)
  const verification =
    run && hasRunEvidence(run) ? (run.verification ?? null) : null
  const decisionKind: TaskReadinessPack['decisionKind'] = task.reviewAt
    ? 'review'
    : task.stage === 'doing' && run && (run.status === 'error' || run.status === 'canceled')
      ? 'run-failed'
      : null
  const choices = decisionKind
    ? decisionChoices({ kind: decisionKind, canAccept: verdict.canAccept })
    : []
  const proposal = task.proposalId
    ? (library.proposals.find((item) => item.id === task.proposalId && !item.deletedAt) ?? null)
    : null
  const proposalLink =
    task.proposalId && task.projectId
      ? proposalUri(project ?? task.projectId, task.proposalId)
      : null
  const memos = library.memos
    .filter((memo) => !memo.deletedAt && memo.taskId === taskId)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order || a.title.localeCompare(b.title))
    .map((memo) => ({ id: memo.id, title: memo.title, uri: memoUri(memo.id) }))
  const waitingSince = task.reviewAt
    ? task.reviewAt
    : decisionKind === 'run-failed' && run
      ? (run.finishedAt ?? run.startedAt)
      : null

  return {
    kind: 'task',
    taskId: task.id,
    projectId: task.projectId,
    proposalId: proposal && !proposal.deletedAt ? proposal.id : null,
    title: task.title,
    uri: taskUri(project, task.id),
    waitingSince,
    priority: task.priority,
    deadline: task.deadline,
    reviewNote: task.reviewNote,
    requireEvidence,
    decisionKind,
    choices,
    grade: verdict.grade,
    canAccept: verdict.canAccept,
    issues: verdict.issues,
    unmetRequired: acceptance.unmetRequired,
    evidence: verification,
    evidenceSummary: evidenceCounts(verification),
    provenance: {
      runId: run?.id ?? null,
      runStatus: run?.status ?? null,
      startedAt: run?.startedAt ?? null,
      finishedAt: run?.finishedAt ?? null,
      durationMs: run?.durationMs ?? null,
      commit: task.commit.trim(),
      machine: task.machine.trim(),
      model: task.model.trim(),
      evidenceSource: verification?.source ?? null,
      recordedAt: verification?.recordedAt ?? null,
    },
    lastResolution: lastResolution(resolutionsForTask(library.resolutions, taskId)),
    openComments: library.reviewComments.filter(
      (comment) =>
        !comment.deletedAt && comment.status === 'open' && comment.taskId === taskId,
    ).length,
    memos,
    links: {
      taskUri: taskUri(project, task.id),
      proposalUri: proposalLink,
      diffCommit: task.commit.trim() ? task.commit.trim() : null,
    },
    delta: buildTaskDelta(library, taskId, {
      since: options.since,
      requireEvidence,
    }),
  }
}

/** One proposal's decision-ready pack, aggregating every attached card. */
export function buildProposalPack(
  library: Library,
  proposalId: string,
  options: ProposalPackOptions = {},
): ProposalReadinessPack | null {
  const proposal = library.proposals.find(
    (item) => item.id === proposalId && !item.deletedAt,
  )
  if (!proposal) return null

  const project = liveProject(library, proposal.projectId)
  const progress = proposalProgress(library, proposalId)
  const tasks = proposalTasks(library, proposalId)
  const packs = tasks
    .map((task) =>
      buildTaskPack(library, task.id, {
        requireEvidence: options.requireEvidenceFor?.(task) ?? true,
      }),
    )
    .filter((pack): pack is TaskReadinessPack => Boolean(pack))
  const completedAt = tasks.reduce(
    (latest, task) =>
      task.completedAt && task.completedAt > latest ? task.completedAt : latest,
    '',
  )

  return {
    kind: 'proposal',
    proposalId: proposal.id,
    projectId: proposal.projectId,
    title: proposal.title,
    goal: proposal.goal,
    uri: proposalUri(project ?? proposal.projectId, proposal.id),
    progress,
    readyToClose: proposalReadyToClose(proposal, progress),
    waitingSince: completedAt || proposal.updatedAt,
    packs,
    needsReview: packs.filter((pack) => pack.decisionKind === 'review').length,
    failedRuns: packs.filter((pack) => pack.decisionKind === 'run-failed').length,
    unmetRequired: packs.reduce((sum, pack) => sum + pack.unmetRequired, 0),
    lastResolution: lastResolution(resolutionsForProposal(library.resolutions, proposalId)),
    openComments: library.reviewComments.filter(
      (comment) =>
        !comment.deletedAt &&
        comment.status === 'open' &&
        (comment.proposalId === proposalId ||
          (comment.taskId !== null && tasks.some((task) => task.id === comment.taskId))),
    ).length,
    delta: buildProposalDelta(library, proposalId, { since: options.since }),
    links: {
      proposalUri: proposalUri(project ?? proposal.projectId, proposal.id),
      tasks: packs.map((pack) => ({ id: pack.taskId, title: pack.title, uri: pack.uri })),
    },
  }
}
