/**
 * 黑板事件日志。
 *
 * 默认用内存环形缓冲；在 txiki.js 里可以换成本地 SQLite。为了不让 Node /
 * Vitest 在 import 本文件时因为 `tjs:sqlite` 不存在而崩掉，SQLite 版本做了
 * 两层隔离：
 * 1. 非 txiki 环境（没有全局 `tjs`）直接返回 null；
 * 2. 真要用 SQLite 时才动态 `import('tjs:sqlite')`，加载完成前事件先落内存。
 */
import type { BlackboardEvent } from '../src/shared/blackboard'

/** 事件落盘/缓存的统一接口。 */
export interface BlackboardEventSink {
  append(event: BlackboardEvent): void
  list(cursor?: number, limit?: number): BlackboardEvent[]
  close(): void
}

/** 内存事件缓冲，也是无 DB 场景和测试的默认实现。 */
export function createMemoryEventSink(limit = 500): BlackboardEventSink {
  const capacity = Math.max(1, limit)
  const events: BlackboardEvent[] = []
  let closed = false

  return {
    append(event) {
      if (closed) return
      events.push(event)
      if (events.length > capacity) events.splice(0, events.length - capacity)
    },
    list(cursor = 0, max = capacity) {
      if (closed) return []
      return events.filter((event) => event.seq > cursor).slice(0, Math.max(0, max))
    },
    close() {
      closed = true
      events.length = 0
    },
  }
}

interface SqliteStatementLike {
  run(...args: unknown[]): void
  all(...args: unknown[]): unknown[]
}

interface SqliteDatabaseLike {
  exec(sql: string): void
  prepare(sql: string): SqliteStatementLike
  close(): void
}

interface EventRow {
  seq: number
  id: string
  type: BlackboardEvent['type']
  actor: string
  at: string
  data: string
}

/** 可选 SQLite 事件日志；环境不支持时返回 null。 */
export function createSqliteEventSink(path: string): BlackboardEventSink | null {
  // Node / 浏览器没有 txiki.js 的 tjs 全局，直接走 null，避免无谓的动态 import
  if (typeof tjs === 'undefined') return null

  let db: SqliteDatabaseLike | null = null
  let insert: SqliteStatementLike | null = null
  let closed = false
  const pending: BlackboardEvent[] = []

  const insertEvent = (target: SqliteStatementLike, event: BlackboardEvent): void => {
    target.run(event.id, event.type, event.actor, event.at, JSON.stringify(event.data))
  }

  import('tjs:sqlite')
    .then((module) => {
      const { Database } = module as { Database: new (dbName: string) => SqliteDatabaseLike }
      const opened = new Database(path)
      opened.exec(
        'CREATE TABLE IF NOT EXISTS blackboard_events (' +
          'seq INTEGER PRIMARY KEY AUTOINCREMENT, ' +
          'id TEXT NOT NULL, ' +
          'type TEXT NOT NULL, ' +
          'actor TEXT NOT NULL, ' +
          'at TEXT NOT NULL, ' +
          'data TEXT NOT NULL)',
      )
      insert = opened.prepare(
        'INSERT INTO blackboard_events (id, type, actor, at, data) VALUES (?, ?, ?, ?, ?)',
      )
      db = opened
      for (const event of pending.splice(0)) insertEvent(insert, event)
    })
    .catch(() => {
      // 打开失败时继续保持内存缓冲，不影响黑板主流程
    })

  return {
    append(event) {
      if (closed) return
      if (!db || !insert) {
        pending.push(event)
        return
      }
      insertEvent(insert, event)
    },
    list(cursor = 0, limit = 500) {
      if (closed) return []
      const max = Math.max(0, limit)
      if (!db) {
        return pending.filter((event) => event.seq > cursor).slice(0, max)
      }
      const rows = db
        .prepare(
          'SELECT seq, id, type, actor, at, data FROM blackboard_events ' +
            'WHERE seq > ? ORDER BY seq ASC LIMIT ?',
        )
        .all(cursor, max) as EventRow[]
      return rows.map((row) => ({
        seq: row.seq,
        id: row.id,
        type: row.type,
        actor: row.actor,
        at: row.at,
        data: JSON.parse(row.data) as unknown,
      }))
    },
    close() {
      closed = true
      pending.length = 0
      if (db) {
        db.close()
        db = null
        insert = null
      }
    },
  }
}
