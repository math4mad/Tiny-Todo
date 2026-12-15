// Stage 56 — Done 之前的判定口径。
//
// 验收面板上「通过」按钮不能只看一眼就点：先按卡片上的必须项和这次运行的
// 证据算出一个档位，再决定能不能进 Done：
//
//   complete         有证据、运行成功、必须项全部满足        → 可验收
//   mostly-complete  有证据、运行成功、有已知缺口             → 可验收（缺口留在卡片上）
//   needs-rework     证据不足 / 与验收标准冲突 / 运行失败      → 只能退回
//   needs-human      没有 agent 运行或项目策略放宽证据要求    → 必须人工签字
//
// 「缺证据的运行被挡在待验收」是这里的硬规则：只要卡片有 agent 运行但没带回
// 证据，除非项目策略显式把 verification 设为 optional，否则只能退回返工。
import { hasRunEvidence, type AgentRun, type Task } from './types'
import { splitAcceptance } from './review'

export type DoneGrade = 'complete' | 'mostly-complete' | 'needs-rework' | 'needs-human'

export const DONE_GRADES: readonly DoneGrade[] = [
  'complete',
  'mostly-complete',
  'needs-rework',
  'needs-human',
] as const

export type DoneIssue =
  | { kind: 'missing-evidence' }
  | { kind: 'run-failed' }
  | { kind: 'run-canceled' }
  | { kind: 'run-running' }
  | { kind: 'failed-commands'; commands: string[] }
  | { kind: 'failed-tests'; failed: number }
  | { kind: 'unmet-required'; titles: string[] }

export interface DoneVerdict {
  grade: DoneGrade
  /** 验收通过能否把卡片推进 Done（人工签字只在 canAccept 时有效）。 */
  canAccept: boolean
  issues: DoneIssue[]
}

export interface GradeOptions {
  /** 项目策略的验证要求；默认 true（必须有证据）。 */
  requireEvidence?: boolean
}

/** 最新的一次运行（按开始时间；没有 taskId 的忽略）。 */
export function latestRunForTask(
  runs: Iterable<AgentRun>,
  taskId: string,
): AgentRun | null {
  let latest: AgentRun | null = null
  for (const run of runs) {
    if (!run || run.taskId !== taskId || run.deletedAt) continue
    if (!latest || (run.startedAt ?? '') > (latest.startedAt ?? '')) latest = run
  }
  return latest
}

/**
 * 给一张待验收卡片定档。
 *
 * - 没有 agent 运行：人工交付，needs-human，签收即可通过（仍提示未满足项）。
 * - 运行还在跑：needs-human，暂不允许验收。
 * - 运行失败 / 无证据 / 证据冲突：needs-rework，禁止验收。
 * - 证据通过但必须项缺失：mostly-complete，可验收且缺口留在卡片上。
 * - 全部满足：complete。
 */
export function gradeTask(
  task: Pick<Task, 'checklist'>,
  run: AgentRun | null | undefined,
  options: GradeOptions = {},
): DoneVerdict {
  const requireEvidence = options.requireEvidence !== false
  const acceptance = splitAcceptance(task.checklist)
  const unmetTitles = acceptance.required.filter((item) => !item.done).map((item) => item.title)

  if (!run) {
    return {
      grade: 'needs-human',
      canAccept: true,
      issues: unmetTitles.length ? [{ kind: 'unmet-required', titles: unmetTitles }] : [],
    }
  }

  if (run.status === 'running') {
    return { grade: 'needs-human', canAccept: false, issues: [{ kind: 'run-running' }] }
  }

  const issues: DoneIssue[] = []
  if (run.status === 'error') issues.push({ kind: 'run-failed' })
  if (run.status === 'canceled') issues.push({ kind: 'run-canceled' })

  const evidence = hasRunEvidence(run)
  if (!evidence) {
    if (requireEvidence) {
      issues.push({ kind: 'missing-evidence' })
      if (unmetTitles.length) issues.push({ kind: 'unmet-required', titles: unmetTitles })
      return { grade: 'needs-rework', canAccept: false, issues }
    }
    if (unmetTitles.length) issues.push({ kind: 'unmet-required', titles: unmetTitles })
    return { grade: 'needs-human', canAccept: true, issues }
  }

  const failedCommands =
    run.verification?.commands
      .filter((command) => command.exitCode !== null && command.exitCode !== 0)
      .map((command) => command.command) ?? []
  const failedTests = run.verification?.tests?.failed ?? 0
  if (failedCommands.length) issues.push({ kind: 'failed-commands', commands: failedCommands })
  if (failedTests > 0) issues.push({ kind: 'failed-tests', failed: failedTests })

  if (issues.length > 0) return { grade: 'needs-rework', canAccept: false, issues }
  if (unmetTitles.length > 0) {
    return {
      grade: 'mostly-complete',
      canAccept: true,
      issues: [{ kind: 'unmet-required', titles: unmetTitles }],
    }
  }
  return { grade: 'complete', canAccept: true, issues: [] }
}
