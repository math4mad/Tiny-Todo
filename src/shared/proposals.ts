/**
 * P0-6 — 同源任务聚合的读模型。
 *
 * 提案本身只存目标与来源；完成度、当前在做什么都由名下任务实时推导，所以
 * 页面、MCP 和测试看到的是同一个数，不需要在写路径上维护冗余计数。
 */
import type { Library, Proposal, ProposalStatus, Task } from './types'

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

export function proposalProgressFromTasks(tasks: Task[]): ProposalProgress {
  const done = tasks.filter((task) => task.status === 'completed').length
  return {
    total: tasks.length,
    done,
    open: tasks.filter((task) => task.status === 'open').length,
    doing: tasks.filter((task) => task.status === 'open' && task.stage === 'doing').length,
    percent: tasks.length === 0 ? 0 : Math.floor((done / tasks.length) * 100),
  }
}

export function proposalProgress(library: Library, proposalId: string): ProposalProgress {
  return proposalProgressFromTasks(proposalTasks(library, proposalId))
}

/** Every attached card is done — done/archived transitions need at least one card. */
export function proposalAllTasksDone(progress: ProposalProgress): boolean {
  return progress.total > 0 && progress.done === progress.total
}

/**
 * Proposal status state machine.
 *
 * `backlog` is the parking lane for raised-but-not-now proposals: it can be
 * promoted to drafting / active later, archived, or closed once every card is
 * done. `archived` is reversible: restore to active / drafting / backlog at any
 * time, or mark done directly once every card is done. `done` can be reopened
 * or archived; status changes never touch cards, so derived progress stays
 * exactly as-is.
 */
export function canTransitionProposalStatus(
  from: ProposalStatus,
  to: ProposalStatus,
  progress: ProposalProgress,
): boolean {
  if (from === to) return true
  const allDone = proposalAllTasksDone(progress)
  if (from === 'archived') {
    if (to === 'active' || to === 'drafting' || to === 'backlog') return true
    return to === 'done' && allDone
  }
  if (from === 'done') return to === 'active' || to === 'archived'
  if (from === 'backlog') {
    if (to === 'drafting' || to === 'active' || to === 'archived') return true
    return to === 'done' && allDone
  }
  if (from === 'drafting' || from === 'active') {
    if (to === 'archived' || to === 'backlog') return true
    if (to === 'done') return allDone
    return from === 'drafting' && to === 'active'
  }
  return false
}

/**
 * 展示 / 判定用的有效状态：草稿一旦挂上卡片，就已经在推进了。
 *
 * MCP 或手工把提案留成 `drafting` 但名下已有卡片时，页面仍按 `active`
 * 展示并参与收尾判定，避免「任务都做完了却既没有进行中标记也不折叠」。
 */
export function effectiveProposalStatus(
  proposal: Proposal,
  progress: ProposalProgress,
): ProposalStatus {
  return proposal.status === 'drafting' && progress.total > 0 ? 'active' : proposal.status
}

/**
 * 状态提示：名下任务全部完成时，进行中的提案可以归档为 `done`。
 *
 * 只在 UI 上提示，不自动改状态——`done` 是给人确认的，`archived` 才是手动归档。
 */
export function proposalReadyToClose(proposal: Proposal, progress: ProposalProgress): boolean {
  return (
    effectiveProposalStatus(proposal, progress) === 'active' &&
    progress.total > 0 &&
    progress.done === progress.total
  )
}

/**
 * 单张提案是否已经处于收尾态：可收尾（任务全完成），或已手工标记 done /
 * archived。这类提案在列表页折叠收纳，不再占主区。
 */
function closableProposal(library: Library, proposal: Proposal): boolean {
  if (proposal.status === 'done' || proposal.status === 'archived') return true
  return proposalReadyToClose(proposal, proposalProgress(library, proposal.id))
}

/**
 * 一行（父 + 子提案）是否整体可收尾：行内每张提案都已处于收尾态。
 *
 * 父提案可能自己不挂任何任务卡，工作全部拆在子提案里：此时只要子提案
 * 全部可收尾，父行也应一并折叠，而不是因为父层 progress.total === 0
 * 永远留在主区。
 */
export function proposalRowClosable(library: Library, row: ProposalRowView): boolean {
  if (row.children.length === 0) return closableProposal(library, row.proposal)
  const parentDone =
    closableProposal(library, row.proposal) ||
    proposalProgress(library, row.proposal.id).total === 0
  return parentDone && row.children.every((child) => closableProposal(library, child))
}

/**
 * 列表页的三区拆分：进行中的排前面，长期计划的单独一栏，可收尾 / 已收尾的
 * 收进折叠区。父子行一起进出，不会出现父卡留在主区、子提案被折叠拆散的情况。
 */
export function splitProposalRows(
  library: Library,
  projectId: string,
): { active: ProposalRowView[]; backlog: ProposalRowView[]; closing: ProposalRowView[] } {
  const active: ProposalRowView[] = []
  const backlog: ProposalRowView[] = []
  const closing: ProposalRowView[] = []
  for (const row of proposalRows(library, projectId)) {
    if (proposalRowClosable(library, row)) closing.push(row)
    else if (row.proposal.status === 'backlog') backlog.push(row)
    else active.push(row)
  }
  return { active, backlog, closing }
}

/** 一个项目的提案，按手动顺序。 */
export function proposalsForProject(library: Library, projectId: string): Proposal[] {
  return library.proposals.filter(
    (proposal) => !proposal.deletedAt && proposal.projectId === projectId,
  )
}

/* ── 提案层级 ──────────────────────────────────────────────────────────── */

export interface ProposalRowView {
  proposal: Proposal
  /** ③ /to-tickets 拆出来的子提案；空数组 = 单列显示 */
  children: Proposal[]
}

/**
 * 列表页的两层分组。
 *
 * 只嵌套一层：子提案的父必须是顶层节点。更深的节点提回顶层单独显示，
 * 这样任何提案都不会因为父链断了或层级太深而从页面上消失。
 */
export function proposalRows(library: Library, projectId: string): ProposalRowView[] {
  const visible = proposalsForProject(library, projectId).sort(
    (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt),
  )
  const byId = new Map(visible.map((proposal) => [proposal.id, proposal]))
  const isChild = (proposal: Proposal): boolean => {
    if (!proposal.parentProposalId) return false
    const parent = byId.get(proposal.parentProposalId)
    return Boolean(parent && !parent.parentProposalId)
  }
  const children = new Map<string, Proposal[]>()
  for (const item of visible) {
    if (!isChild(item)) continue
    const key = item.parentProposalId as string
    children.set(key, [...(children.get(key) ?? []), item])
  }
  return visible
    .filter((proposal) => !isChild(proposal))
    .map((proposal) => ({ proposal, children: children.get(proposal.id) ?? [] }))
}

/**
 * 六步流程的约定：③ /to-tickets 是拆票节点，子提案从这里开始。
 * 先认标题里的 `/to-tickets`，再退回序号「③」；都没有就不画箭头。
 */
export function handoffTask(tasks: Task[]): Task | null {
  return (
    tasks.find((task) => /\/to-tickets\b/i.test(task.title)) ??
    tasks.find((task) => /^\s*③/.test(task.title)) ??
    null
  )
}

/**
 * 六步流程的 ① /grill-with-docs 节点：对齐产物（GLOSSARY / ADR / Open
 * Questions）挂在它的置顶 memo 上。先认标题里的 `/grill-with-docs`，再退回
 * 序号「①」；都没有就不给提示。
 */
export function alignmentTask(tasks: Task[]): Task | null {
  return (
    tasks.find((task) => /grill-with-docs\b/i.test(task.title)) ??
    tasks.find((task) => /^\s*①/.test(task.title)) ??
    null
  )
}

/**
 * 六步流程的 ④ /implement 节点：它的完成态由子提案的卡片聚合推导，
 * 面板在这一行挂 `↳ 子层 n/m` 徽标。识别方式与 `handoffTask` 一致。
 */
export function implementTask(tasks: Task[]): Task | null {
  return (
    tasks.find((task) => /\/implement\b/i.test(task.title)) ??
    tasks.find((task) => /^\s*④/.test(task.title)) ??
    null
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
