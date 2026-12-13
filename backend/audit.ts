/**
 * P0-3 — 破坏性操作的审计事件。
 *
 * 这里只做纯计算：比较一次写入前后的 library，找出“刚刚被删除”的行。
 * 真正的落库在 storage.ts（`recordAuditDiff` / `recordAudit`），这样 MCP、
 * 页面保存和端到端同步都共用同一条推断，不依赖每个 handler 自己记得调用。
 *
 * 只记元数据：实体 id、标题（截断）和动作，绝不写入 notes / memo 正文。
 */
import type { Library } from '../src/shared/types'

/** 谁发起的动作：本机页面、MCP 客户端、对端设备同步或后端自身。 */
export type AuditSource = 'ui' | 'mcp' | 'peer' | 'system'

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
