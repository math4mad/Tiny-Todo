/**
 * P0-3 — 破坏性操作的审计事件；Stage 55 — 生命周期审计。
 *
 * 这里只做纯计算：比较一次写入前后的 library，找出“刚刚被删除”的行，以及
 * 卡片从创建 / 派发 / 运行 / 验证 / 提交验收 / 通过 / 驳回 / 重开的状态变化。
 * 真正的落库在 storage.ts（`recordAuditDiff` / `recordAudit`），这样 MCP、
 * 页面保存和端到端同步都共用同一条推断，不依赖每个 handler 自己记得调用。
 *
 * 只记元数据：实体 id、标题（截断）、状态与计数，绝不写入 notes / memo 正文，
 * 也不存 prompt / output / 驳回原因正文。
 */
import type { AgentRun, Library, RunVerification } from '../src/shared/types'

/** 谁发起的动作：本机页面、MCP 客户端、对端设备同步或后端自身。 */
export type AuditSource = 'ui' | 'mcp' | 'peer' | 'system' | 'assistant'

/** 审计结果：成功落地的动作，或尝试过但失败的动作（如快照不可用）。 */
export type AuditResult = 'ok' | 'failed'

export interface AuditEvent {
  action: string
  source: AuditSource
  target: string | null
  detail: string | null
  result: AuditResult
}

interface Auditable {
  id: string
  deletedAt?: string | null
  title?: string
}

/** 一次写入里从“活着”变成“已删除”（或整行消失）的条目。 */
function newlyDeleted<T extends Auditable>(before: T[], after: T[]): T[] {
  const next = new Map(after.map((item) => [item.id, item]))
  return before.filter((item) => {
    if (item.deletedAt) return false
    const current = next.get(item.id)
    return !current || Boolean(current.deletedAt)
  })
}

/** 标题进审计前压成一行并截断，避免把整段文本带进去。 */
function label(value: string | undefined, fallback: string): string {
  const clean = (value ?? '').replace(/\s+/g, ' ').trim()
  if (!clean) return fallback
  return clean.length > 80 ? `${clean.slice(0, 77)}…` : clean
}

/**
 * 页面、MCP、对端同步一次写入产生的删除事件。
 *
 * 清空归档没有独立的按钮，等价路径是一次保存里批量删除已完成卡片；
 * 这种情况合并成一条 `archive.clear`，而不是刷屏几十条 `task.delete`。
 */
export function diffDeletions(
  before: Library,
  after: Library,
  source: AuditSource,
): AuditEvent[] {
  const deletedTasks = newlyDeleted(before.tasks, after.tasks)
  const completedOnly =
    deletedTasks.length > 1 && deletedTasks.every((task) => task.status !== 'open')

  const events: AuditEvent[] = completedOnly
    ? [
        {
          action: 'archive.clear',
          source,
          target: 'logbook',
          detail: `${deletedTasks.length} completed to-dos`,
          result: 'ok',
        },
      ]
    : deletedTasks.map((task) => ({
        action: 'task.delete',
        source,
        target: task.id,
        detail: label(task.title, 'to-do'),
        result: 'ok' as const,
      }))

  const kinds = [
    { rows: newlyDeleted(before.projects, after.projects), action: 'project.delete', fallback: 'project' },
    { rows: newlyDeleted(before.areas, after.areas), action: 'area.delete', fallback: 'area' },
    { rows: newlyDeleted(before.tags, after.tags), action: 'tag.delete', fallback: 'tag' },
    { rows: newlyDeleted(before.proposals, after.proposals), action: 'proposal.delete', fallback: 'proposal' },
    { rows: newlyDeleted(before.memos, after.memos), action: 'memo.delete', fallback: 'memo' },
  ]

  for (const kind of kinds) {
    for (const row of kind.rows) {
      events.push({
        action: kind.action,
        source,
        target: row.id,
        // Memos deliberately use their title only: the body is not metadata.
        detail: label(row.title, kind.fallback),
        result: 'ok',
      })
    }
  }

  return events
}

/* ── Stage 55 — 卡片生命周期 ────────────────────────────────────────────── */

/** 两次证据是否同一次写入（用 recordedAt 比较，避免同一证据重复记账）。 */
function sameVerification(a: RunVerification | null | undefined, b: RunVerification | null | undefined): boolean {
  if (!a && !b) return true
  if (!a || !b) return false
  return a.recordedAt === b.recordedAt
}

/** 证据描述只保留计数与退出码，不带 summary 正文。 */
function describeVerification(verification: RunVerification): string {
  const parts: string[] = []
  if (verification.commands.length) {
    const failed = verification.commands.filter((command) => command.exitCode !== 0).length
    parts.push(`commands ${verification.commands.length}${failed ? ` (${failed} failed)` : ''}`)
  }
  if (verification.tests) {
    const { passed, total, failed } = verification.tests
    const passedLabel = passed ?? '?'
    const totalLabel = total != null ? `/${total}` : ''
    parts.push(`tests ${passedLabel}${totalLabel}${failed ? ` (${failed} failed)` : ''}`)
  }
  if (verification.diff) {
    parts.push(`diff ${verification.diff.files}f +${verification.diff.insertions}/-${verification.diff.deletions}`)
  }
  parts.push(verification.source)
  return parts.join(' · ')
}

/** 证据里是否有失败（非零退出码或失败测试），只读计数。 */
function verificationFailed(verification: RunVerification): boolean {
  if (verification.commands.some((command) => command.exitCode !== null && command.exitCode !== 0)) return true
  return Boolean(verification.tests && (verification.tests.failed ?? 0) > 0)
}

/** 运行耗时只到秒/分钟，属于元数据；没有记录时省略。 */
function durationLabel(run: AgentRun): string | null {
  if (!run.durationMs || run.durationMs <= 0) return null
  const seconds = run.durationMs / 1000
  return seconds >= 60 ? `${Math.round(seconds / 60)}m` : `${Math.round(seconds)}s`
}

/**
 * 一次写入里的卡片生命周期事件。
 *
 * 仍然只从 diff 推断，所以 UI 保存、MCP 调用和对端同步都会自动留下同一条
 * 时间线，不需要调用方配合，也不会给保存路径增加额外的查询。
 * 事件顺序按「创建 → 运行/验证 → 提审/验收」排列，方便卡片时间线按时间读。
 */
export function diffLifecycle(before: Library, after: Library, source: AuditSource): AuditEvent[] {
  const opening: AuditEvent[] = []
  const flow: AuditEvent[] = []
  const review: AuditEvent[] = []

  const beforeTasks = new Map(before.tasks.map((task) => [task.id, task]))
  for (const task of after.tasks) {
    if (task.deletedAt) continue
    const prev = beforeTasks.get(task.id)
    const detail = label(task.title, 'to-do')
    if (!prev) {
      opening.push({ action: 'task.create', source, target: task.id, detail, result: 'ok' })
      continue
    }
    if (prev.deletedAt) {
      opening.push({ action: 'task.restore', source, target: task.id, detail, result: 'ok' })
      continue
    }
    if (prev.status === 'completed' && task.status === 'open') {
      opening.push({ action: 'task.reopen', source, target: task.id, detail, result: 'ok' })
    }
    if (!prev.reviewAt && task.reviewAt) {
      review.push({ action: 'task.submit', source, target: task.id, detail, result: 'ok' })
    }
    if (prev.reviewAt && !task.reviewAt) {
      if (task.status === 'completed' || task.stage === 'done') {
        review.push({ action: 'task.accept', source, target: task.id, detail, result: 'ok' })
      } else if (task.reviewNote) {
        review.push({ action: 'task.reject', source, target: task.id, detail, result: 'failed' })
      }
    }
  }

  const beforeRuns = new Map(before.agentRuns.map((run) => [run.id, run]))
  for (const run of after.agentRuns) {
    if (run.deletedAt) continue
    const prev = beforeRuns.get(run.id)
    const target = run.taskId ?? run.id
    const agent = label(run.agentName || run.agentId, 'agent')
    if (!prev) {
      flow.push({ action: 'task.dispatch', source, target, detail: agent, result: 'ok' })
    }
    if (run.status !== 'running' && (!prev || prev.status === 'running')) {
      const duration = durationLabel(run)
      flow.push({
        action: 'task.run',
        source,
        target,
        detail: [agent, run.status, duration].filter(Boolean).join(' · '),
        result: run.status === 'ok' ? 'ok' : 'failed',
      })
    }
    if (
      run.verification &&
      (!prev || !sameVerification(prev.verification, run.verification))
    ) {
      flow.push({
        action: 'task.verify',
        source,
        target,
        detail: describeVerification(run.verification),
        result: verificationFailed(run.verification) ? 'failed' : 'ok',
      })
    }
  }

  return [...opening, ...flow, ...review]
}
