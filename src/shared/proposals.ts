/**
 * P0-6 — 同源任务聚合的读模型。
 *
 * 提案本身只存目标与来源；完成度、当前在做什么都由名下任务实时推导，所以
 * 页面、MCP 和测试看到的是同一个数，不需要在写路径上维护冗余计数。
 */
import type { Library, Proposal, Task } from './types'

export interface ProposalProgress {
  /** 名下未删除的任务数 */
  total: number
  done: number
  open: number
  /** 看板上处于 doing 的任务数（含待验收） */
  doing: number
  /** 0–100，向下取整；没有任务时为 0 */
  percent: number
}

/** 提案名下的任务，按看板习惯排序：置顶 → 手动顺序 → 创建时间。 */
export function proposalTasks(library: Library, proposalId: string): Task[] {
  return library.tasks
    .filter((task) => !task.deletedAt && task.proposalId === proposalId)
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        a.order - b.order ||
        a.createdAt.localeCompare(b.createdAt),
    )
}

export function proposalProgress(library: Library, proposalId: string): ProposalProgress {
  const tasks = proposalTasks(library, proposalId)
  const done = tasks.filter((task) => task.status === 'completed').length
  return {
    total: tasks.length,
    done,
    open: tasks.filter((task) => task.status === 'open').length,
    doing: tasks.filter((task) => task.status === 'open' && task.stage === 'doing').length,
    percent: tasks.length === 0 ? 0 : Math.floor((done / tasks.length) * 100),
  }
}

/**
 * 状态提示：名下任务全部完成时，`active` 提案可以归档为 `done`。
 *
 * 只在 UI 上提示，不自动改状态——`done` 是给人确认的，`archived` 才是手动归档。
 */
export function proposalReadyToClose(proposal: Proposal, progress: ProposalProgress): boolean {
  return proposal.status === 'active' && progress.total > 0 && progress.done === progress.total
}

/** 一个项目的提案，按手动顺序。 */
export function proposalsForProject(library: Library, projectId: string): Proposal[] {
  return library.proposals.filter(
    (proposal) => !proposal.deletedAt && proposal.projectId === projectId,
  )
}

/**
 * 某张任务卡可以归属的提案：同项目优先；任务还没有项目时放开全部，
 * 让“先建卡、后归档”也能用。
 */
export function proposalsForTask(
  library: Library,
  projectId: string | null,
): Proposal[] {
  return library.proposals.filter(
    (proposal) => !proposal.deletedAt && (projectId === null || proposal.projectId === projectId),
  )
}
