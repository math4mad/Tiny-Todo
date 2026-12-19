// Stage 77 — 人类信箱 P0：「待决」队列的纯读模型。
//
// 不新增表：每一项都是现有实体（待验收卡片 / 失败运行 / 可收尾提案）的
// 只读投影，处理动作仍落回原来的 reducer。排序把最需要判断的放前面。
import { hasRunEvidence } from './types'
import type {
  AgentRun,
  Consultation,
  Library,
  Priority,
  RunVerification,
  Task,
} from './types'
import type { HealthDecisions } from './health'
import { gradeTask, type DoneGrade } from './rubric'
import { splitAcceptance } from './review'
import { proposalProgress, proposalReadyToClose } from './proposals'
import { projectUri, proposalUri, taskUri } from './uri'

export type DecisionKind = 'review' | 'run-failed' | 'proposal-ready' | 'consult'

/** The concrete action behind a choice shown on a decision card. */
export type DecisionChoiceId = 'accept' | 'review' | 'open' | 'open-proposal' | 'answer'

export interface DecisionChoice {
  id: DecisionChoiceId
  recommended: boolean
}

export interface DecisionItem {
  id: string
  kind: DecisionKind
  projectId: string | null
  taskId: string | null
  proposalId: string | null
  runId: string | null
  title: string
  /** ISO time the item started waiting (reviewAt / run finished / proposal ready) */
  waitingSince: string
  priority: Priority
  deadline: string | null
  grade: DoneGrade | null
  canAccept: boolean
  /** 只读证据摘要（元数据，不含命令输出正文）；没有证据为 null */
  evidence: RunVerification | null
  unmetRequired: number
  reviewNote: string
  /** 项目策略是否要求证据（验收动作必须用同一个口径回放门禁）。 */
  requireEvidence: boolean
  uri: string
  /** Stage 82 — structured consultation request for kind 'consult' */
  consultationId: string | null
  consultation: Consultation | null
}

export interface DecisionOptions {
  /** 按项目策略判断是否必须有运行证据；缺省一律 required。 */
  requireEvidenceFor?: (task: Task) => boolean
}

function evidenceOf(run: AgentRun | null | undefined): RunVerification | null {
  return run && hasRunEvidence(run) ? (run.verification ?? null) : null
}

/** 按项目维度查最新 run，避免每张卡线性扫全部 runs。 */
function latestRunsByTask(runs: AgentRun[]): Map<string, AgentRun> {
  const map = new Map<string, AgentRun>()
  for (const run of runs) {
    if (run.deletedAt || !run.taskId) continue
    const current = map.get(run.taskId)
    if (!current || (run.startedAt ?? '') > (current.startedAt ?? '')) map.set(run.taskId, run)
  }
  return map
}

/** 同一张卡既有待验收又有失败 run 时只保留待验收，不重复出现。 */
export function collectDecisionItems(
  library: Library,
  options: DecisionOptions = {},
): DecisionItem[] {
  const projectById = new Map(
    library.projects.filter((project) => !project.deletedAt).map((project) => [project.id, project]),
  )
  const runs = latestRunsByTask(library.agentRuns)
  const requireFor = (task: Task): boolean => options.requireEvidenceFor?.(task) ?? true
  const items: DecisionItem[] = []

  for (const task of library.tasks) {
    if (task.deletedAt || task.status !== 'open') continue
    const project = task.projectId ? projectById.get(task.projectId) : undefined
    const run = runs.get(task.id) ?? null
    const projectId = task.projectId ?? null

    if (task.reviewAt) {
      const verdict = gradeTask(task, run, { requireEvidence: requireFor(task) })
      const unmet = splitAcceptance(task.checklist).unmetRequired
      items.push({
        id: `review:${task.id}`,
        kind: 'review',
        projectId,
        taskId: task.id,
        proposalId: null,
        runId: run?.id ?? null,
        title: task.title,
        waitingSince: task.reviewAt,
        priority: task.priority,
        deadline: task.deadline,
        grade: verdict.grade,
        canAccept: verdict.canAccept,
        evidence: evidenceOf(run),
        unmetRequired: unmet,
        reviewNote: task.reviewNote,
        requireEvidence: requireFor(task),
        uri: taskUri(project ?? null, task.id),
        consultationId: null,
        consultation: null,
      })
      continue
    }

    if (task.stage === 'doing' && run && (run.status === 'error' || run.status === 'canceled')) {
      const verdict = gradeTask(task, run, { requireEvidence: requireFor(task) })
      const unmet = splitAcceptance(task.checklist).unmetRequired
      items.push({
        id: `run-failed:${task.id}`,
        kind: 'run-failed',
        projectId,
        taskId: task.id,
        proposalId: null,
        runId: run.id,
        title: task.title,
        waitingSince: run.finishedAt ?? run.startedAt,
        priority: task.priority,
        deadline: task.deadline,
        grade: verdict.grade,
        canAccept: false,
        evidence: evidenceOf(run),
        unmetRequired: unmet,
        reviewNote: task.reviewNote,
        requireEvidence: requireFor(task),
        uri: taskUri(project ?? null, task.id),
        consultationId: null,
        consultation: null,
      })
    }
  }

  for (const proposal of library.proposals) {
    if (proposal.deletedAt || proposal.status === 'backlog') continue
    const progress = proposalProgress(library, proposal.id)
    if (!proposalReadyToClose(proposal, progress)) continue
    const project = projectById.get(proposal.projectId)
    const attached = library.tasks.filter(
      (task) => !task.deletedAt && task.proposalId === proposal.id && task.completedAt,
    )
    const completedAt = attached.reduce(
      (latest, task) => ((task.completedAt ?? '') > latest ? (task.completedAt ?? '') : latest),
      '',
    )
    items.push({
      id: `proposal-ready:${proposal.id}`,
      kind: 'proposal-ready',
      projectId: proposal.projectId,
      taskId: null,
      proposalId: proposal.id,
      runId: null,
      title: proposal.title,
      waitingSince: completedAt || proposal.updatedAt,
      priority: 0,
      deadline: null,
      grade: null,
      canAccept: false,
      evidence: null,
      unmetRequired: 0,
      reviewNote: '',
      requireEvidence: true,
      uri: proposalUri(project ?? proposal.projectId, proposal.id),
      consultationId: null,
      consultation: null,
    })
  }

  for (const consultation of library.consultations) {
    if (consultation.deletedAt || consultation.status !== 'open') continue
    const project = consultation.projectId
      ? projectById.get(consultation.projectId)
      : undefined
    const task = consultation.taskId
      ? library.tasks.find((item) => item.id === consultation.taskId && !item.deletedAt)
      : undefined
    const linkedProjectId = consultation.projectId ?? task?.projectId ?? null
    const linkedProject = linkedProjectId ? projectById.get(linkedProjectId) : project
    const run = consultation.taskId ? (runs.get(consultation.taskId) ?? null) : null
    const uri = task
      ? taskUri(linkedProject ?? null, task.id)
      : consultation.proposalId
        ? proposalUri(linkedProject ?? consultation.projectId ?? '', consultation.proposalId)
        : linkedProject
          ? projectUri(linkedProject)
          : 'tiny-todo://decisions'
    items.push({
      id: `consult:${consultation.id}`,
      kind: 'consult',
      projectId: linkedProjectId,
      taskId: consultation.taskId,
      proposalId: consultation.proposalId,
      runId: run?.id ?? null,
      title: consultation.question,
      waitingSince: consultation.createdAt,
      priority: consultation.blocking ? 3 : 1,
      deadline: null,
      grade: null,
      canAccept: false,
      evidence: evidenceOf(run),
      unmetRequired: 0,
      reviewNote: consultation.riskNote,
      requireEvidence: true,
      uri,
      consultationId: consultation.id,
      consultation,
    })
  }

  return items.sort(compareDecisionItems)
}

/**
 * Deterministic options for a decision card: the same reducers/actions as
 * before, plus one recommended choice derived from `canAccept`. Never executes.
 */
export function decisionChoices(item: Pick<DecisionItem, 'kind' | 'canAccept'>): DecisionChoice[] {
  if (item.kind === 'review') {
    return [
      { id: 'accept', recommended: item.canAccept },
      { id: 'review', recommended: !item.canAccept },
    ]
  }
  if (item.kind === 'run-failed') return [{ id: 'open', recommended: true }]
  if (item.kind === 'consult') return [{ id: 'answer', recommended: true }]
  return [{ id: 'open-proposal', recommended: true }]
}

/** Count the read-only decisions by kind for the health contract (no bodies). */
export function countDecisionItems(items: Pick<DecisionItem, 'kind'>[]): HealthDecisions {
  const counts: HealthDecisions = {
    total: items.length,
    review: 0,
    runFailed: 0,
    proposalReady: 0,
    consult: 0,
  }
  for (const item of items) {
    if (item.kind === 'review') counts.review += 1
    else if (item.kind === 'run-failed') counts.runFailed += 1
    else if (item.kind === 'consult') counts.consult += 1
    else counts.proposalReady += 1
  }
  return counts
}

/** 排序：先看紧迫度（返工 > 失败 > 咨询 > 待验收 > 提案收尾），再优先级、等待时长。 */
export function decisionRank(item: Pick<DecisionItem, 'kind' | 'grade'>): number {
  if (item.kind === 'review') return item.grade === 'needs-rework' ? 0 : 3
  if (item.kind === 'run-failed') return 1
  if (item.kind === 'consult') return 2
  return 4
}

export function compareDecisionItems(a: DecisionItem, b: DecisionItem): number {
  return (
    decisionRank(a) - decisionRank(b) ||
    b.priority - a.priority ||
    a.waitingSince.localeCompare(b.waitingSince) ||
    a.id.localeCompare(b.id)
  )
}

/** 把证据压成界面要用的计数；不读命令正文。 */
export function evidenceCounts(evidence: RunVerification | null): {
  commands: number
  failedCommands: number
  tests: string | null
  diff: string | null
} {
  if (!evidence) return { commands: 0, failedCommands: 0, tests: null, diff: null }
  const commands = evidence.commands.length
  const failedCommands = evidence.commands.filter(
    (command) => command.exitCode !== null && command.exitCode !== 0,
  ).length
  const tests = evidence.tests
    ? `${evidence.tests.passed ?? '?'}/${evidence.tests.total ?? '?'}`
    : null
  const diff = evidence.diff
    ? `${evidence.diff.files}f +${evidence.diff.insertions}/-${evidence.diff.deletions}`
    : null
  return { commands, failedCommands, tests, diff }
}
