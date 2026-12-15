// Stage 13 — SQLite as the app's source of truth.
//
// The page and the MCP server both still speak one `Library` JSON document, so
// the rest of the app is unchanged; what changed is *where it is stored*:
//
//   page ⇄ tiny.api ⇄ SQLite (todo.db)  →  debounced JSON export (todo.json)
//
// Why a database: two devices (or two agents on one device) writing the single
// JSON file lose each other's rows — there is no transaction and no row-level
// write. SQLite gives that, and indexing `stage` / `project_id` / `status` makes
// the board and the workspace index cheap once the library grows.
//
// Why one table per entity with a JSON payload column: the entities are a
// document model that changes shape often (Stage 12 alone added three task
// fields). Columns the UI and MCP actually filter on get their own indexed
// column; everything else rides along in `payload`, so adding a field is a type
// change, not a migration.
//
// The `.db` lives in the synced folder, next to the JSON export. That export
// stays the portable truth: if the database is missing or unusable (iCloud may
// hand us a truncated copy), `openDb` returns `null` and main.ts re-imports.
import { Database } from 'tjs:sqlite'
import { normalizeLibrary } from '../src/shared/library'
import type { Library } from '../src/shared/types'

/**
 * Bumped when the SQL below changes shape; a mismatch re-imports the export.
 *
 * v4 (Stage 53) — `AgentRun.verification` 与 `Task.reviewNote` 只进 `payload`，
 * SQL 不变；仍然升版本，让 P1-8 的「迁移前快照」在第一次启动时留档。
 */
export const DB_SCHEMA_VERSION = 4

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  stage TEXT,
  status TEXT,
  when_key TEXT,
  completed_at TEXT,
  ord REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_project ON tasks(project_id, stage);
CREATE INDEX IF NOT EXISTS tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS tasks_completed ON tasks(completed_at);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  key TEXT,
  area_id TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS projects_key ON projects(key);

CREATE TABLE IF NOT EXISTS areas (
  id TEXT PRIMARY KEY,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);

-- P0-6 — 同源任务聚合节点；任务通过 proposal_id 一对一归属。
CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  status TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS proposals_project ON proposals(project_id);

CREATE TABLE IF NOT EXISTS memos (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  ord REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS memos_task ON memos(task_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  sender TEXT,
  created_at TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_task ON chat_messages(task_id);

CREATE TABLE IF NOT EXISTS skill_links (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  skill_id TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS skill_links_project ON skill_links(project_id);

CREATE TABLE IF NOT EXISTS link_categories (
  id TEXT PRIMARY KEY,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS links (
  id TEXT PRIMARY KEY,
  category_id TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS links_category ON links(category_id);

CREATE TABLE IF NOT EXISTS agent_providers (
  id TEXT PRIMARY KEY,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_models (
  id TEXT PRIMARY KEY,
  provider_id TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  role TEXT,
  task_type TEXT,
  model_id TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mcp_servers (
  id TEXT PRIMARY KEY,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  project_id TEXT,
  status TEXT,
  started_at TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_task ON agent_runs(task_id);
CREATE INDEX IF NOT EXISTS runs_started ON agent_runs(started_at);

CREATE TABLE IF NOT EXISTS room_boards (
  id TEXT PRIMARY KEY,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS room_topics (
  id TEXT PRIMARY KEY,
  room_id TEXT,
  status TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS room_topics_room ON room_topics(room_id);

CREATE TABLE IF NOT EXISTS room_posts (
  id TEXT PRIMARY KEY,
  room_id TEXT,
  topic_id TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS room_posts_topic ON room_posts(topic_id);

CREATE TABLE IF NOT EXISTS room_agent_cards (
  id TEXT PRIMARY KEY,
  room_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS room_agent_cards_room ON room_agent_cards(room_id, enabled);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  source TEXT,
  target TEXT,
  detail TEXT,
  result TEXT
);
CREATE INDEX IF NOT EXISTS audit_at ON audit(at);
CREATE INDEX IF NOT EXISTS audit_target ON audit(target);
`

type Row = Record<string, unknown>

/**
 * One entity kind: its table, the indexed columns beside `payload`, and how to
 * project a library row onto them. `payload` always holds the whole row, so a
 * column is an optimisation (it can be filtered in SQL), never the only copy.
 */
interface EntitySpec {
  table: string
  /** the Library key this table backs */
  key: keyof Library
  columns: string[]
  values: (row: Row) => unknown[]
}

interface SpecRow {
  row: Row
  values: unknown[]
}

const at = (row: Row, key: string): unknown => row[key] ?? null

const SPECS: EntitySpec[] = [
  {
    table: 'tasks',
    key: 'tasks',
    columns: ['project_id', 'stage', 'status', 'when_key', 'completed_at', 'ord', 'proposal_id'],
    values: (row) => [
      at(row, 'projectId'),
      at(row, 'stage'),
      at(row, 'status'),
      at(row, 'when'),
      at(row, 'completedAt'),
      Number(row.order) || 0,
      at(row, 'proposalId'),
    ],
  },
  {
    table: 'projects',
    key: 'projects',
    columns: ['key', 'area_id'],
    values: (row) => [at(row, 'key'), at(row, 'areaId')],
  },
  { table: 'areas', key: 'areas', columns: [], values: () => [] },
  { table: 'tags', key: 'tags', columns: [], values: () => [] },
  {
    table: 'proposals',
    key: 'proposals',
    columns: ['project_id', 'status'],
    values: (row) => [at(row, 'projectId'), at(row, 'status')],
  },
  {
    table: 'memos',
    key: 'memos',
    columns: ['task_id', 'pinned', 'ord'],
    values: (row) => [at(row, 'taskId'), row.pinned ? 1 : 0, Number(row.order) || 0],
  },
  {
    table: 'chat_messages',
    key: 'chatMessages',
    columns: ['task_id', 'sender', 'created_at'],
    values: (row) => [at(row, 'taskId'), at(row, 'sender'), at(row, 'createdAt')],
  },
  {
    table: 'skill_links',
    key: 'skillLinks',
    columns: ['project_id', 'skill_id'],
    values: (row) => [at(row, 'projectId'), at(row, 'skillId')],
  },
  { table: 'link_categories', key: 'linkCategories', columns: [], values: () => [] },
  {
    table: 'links',
    key: 'links',
    columns: ['category_id'],
    values: (row) => [at(row, 'categoryId')],
  },
  { table: 'agent_providers', key: 'agentProviders', columns: [], values: () => [] },
  {
    table: 'agent_models',
    key: 'agentModels',
    columns: ['provider_id'],
    values: (row) => [at(row, 'providerId')],
  },
  {
    table: 'agents',
    key: 'agents',
    columns: ['role', 'task_type', 'model_id'],
    values: (row) => [at(row, 'role'), at(row, 'taskType'), at(row, 'modelId')],
  },
  { table: 'mcp_servers', key: 'mcpServers', columns: [], values: () => [] },
  {
    table: 'agent_runs',
    key: 'agentRuns',
    columns: ['task_id', 'project_id', 'status', 'started_at'],
    values: (row) => [at(row, 'taskId'), at(row, 'projectId'), at(row, 'status'), at(row, 'startedAt')],
  },
  { table: 'room_boards', key: 'rooms', columns: [], values: () => [] },
  {
    table: 'room_topics',
    key: 'roomTopics',
    columns: ['room_id', 'status'],
    values: (row) => [at(row, 'roomId'), at(row, 'status')],
  },
  {
    table: 'room_posts',
    key: 'roomPosts',
    columns: ['room_id', 'topic_id'],
    values: (row) => [at(row, 'roomId'), at(row, 'topicId')],
  },
  {
    table: 'room_agent_cards',
    key: 'roomAgentCards',
    columns: ['room_id', 'enabled'],
    values: (row) => [at(row, 'roomId'), row.enabled ? 1 : 0],
  },
]

/** Library-level scalars, kept as one JSON row each in `meta`. */
const META_KEYS = ['version', 'updatedAt', 'billingPolicy', 'linksSeededAt', 'agentsSeededAt'] as const

export interface DbInfo {
  path: string
  schema: number
  rows: Record<string, number>
  sizeBytes: number
  journalMode: string
}

export interface AuditEntry {
  at: string
  action: string
  source: string | null
  target: string | null
  detail: string | null
  result: string | null
}

/** 写审计只需要动作名，其余字段按需补。 */
export interface AuditInput {
  action: string
  source?: string | null
  target?: string | null
  detail?: string | null
  result?: string | null
  at?: string
}

export interface TodoDb {
  path: string
  readLibrary(): Library
  /** Replace every row with the given library, in one transaction. */
  writeLibrary(library: Library): void
  /** One entity straight from its table — what an agent update touches. */
  readEntity(table: string, id: string): Row | null
  /** Rows for one indexed column, e.g. a project's tasks. */
  find(table: string, column: string, value: string): Row[]
  /** P0-2 — 破坏性动作留痕（恢复快照等）。 */
  recordAudit(entry: AuditInput): void
  /** 最近的审计记录，新的在前。 */
  recentAudit(limit?: number): AuditEntry[]
  /** Stage 55 — 某张卡片的时间线（按 target 过滤），新的在前。 */
  auditForTarget(target: string, limit?: number): AuditEntry[]
  info(): Promise<DbInfo>
  close(): void
}

function firstValue(rows: unknown[]): unknown {
  const first = rows[0]
  if (!first || typeof first !== 'object') return undefined
  return Object.values(first as Record<string, unknown>)[0]
}

function isRecord(row: unknown): row is Row {
  return Boolean(row) && typeof row === 'object'
}

/**
 * P1-8 — schema 版本只读探测：文件里记的是哪一版，一个字都不改。
 *
 * `openDb` 会顺手做就地 ALTER 迁移；迁移之前得先知道“文件里的版本”，才能
 * 决定要不要留一份 before-migrate 快照。打不开、没有 meta 表、值不像版本号
 * 时返回 null（调用方把它当成“不认识”，不做额外处理）。
 */
export function storedSchema(path: string): number | null {
  let db: Database
  try {
    db = new Database(path)
  } catch {
    return null
  }
  try {
    const rows = db.prepare("SELECT value FROM meta WHERE key = 'schema'").all() as { value: string }[]
    if (!rows.length) return null
    const schema = Number(JSON.parse(rows[0].value))
    return Number.isFinite(schema) ? schema : null
  } catch {
    return null
  } finally {
    try {
      db.close()
    } catch {
      // 只读探测，句柄关不关都不影响文件
    }
  }
}

/**
 * Open the database, creating the schema when needed.
 *
 * `null` means "do not trust this file": SQLite could not open it, its
 * integrity check failed, or the schema belongs to another version. The caller
 * deletes it and imports the JSON export instead.
 */
export function openDb(path: string): TodoDb | null {
  let db: Database
  try {
    db = new Database(path)
  } catch {
    return null
  }

  const closeQuietly = () => {
    try {
      db.close()
    } catch {
      // closing a broken handle is allowed to fail
    }
  }

  try {
    const check = String(firstValue(db.prepare('PRAGMA integrity_check').all()) ?? '')
    if (check && check !== 'ok') {
      closeQuietly()
      return null
    }
    // A rollback journal, not WAL: iCloud syncs the `.db` file alone and would
    // leave the -wal / -shm sidecars behind on the other machine.
    db.exec('PRAGMA journal_mode = DELETE')
    db.exec('PRAGMA synchronous = FULL')
    db.exec(SCHEMA)
    // P0-6 — additive migration: a v1 database has no proposal_id yet, and
    // CREATE TABLE IF NOT EXISTS cannot add a column to an existing table.
    const taskColumns = db.prepare('PRAGMA table_info(tasks)').all() as { name: string }[]
    if (!taskColumns.some((column) => column.name === 'proposal_id')) {
      db.exec('ALTER TABLE tasks ADD COLUMN proposal_id TEXT')
    }
    db.exec('CREATE INDEX IF NOT EXISTS tasks_proposal ON tasks(proposal_id)')

    // P0-3 — additive migration: the first audit table had no `result` column.
    const auditColumns = db.prepare('PRAGMA table_info(audit)').all() as { name: string }[]
    if (!auditColumns.some((column) => column.name === 'result')) {
      db.exec('ALTER TABLE audit ADD COLUMN result TEXT')
    }
    // Stage 55 — 按 target 查卡片时间线；老库没有这个索引，补上
    db.exec('CREATE INDEX IF NOT EXISTS audit_target ON audit(target)')

    const stored = db.prepare("SELECT value FROM meta WHERE key = 'schema'").all() as { value: string }[]
    const schema = stored.length ? Number(JSON.parse(stored[0].value)) : null
    if (schema !== null && Number.isFinite(schema) && schema > DB_SCHEMA_VERSION) {
      closeQuietly()
      return null
    }
    // P1-8 — 把迁移后的版本写回 meta：上面的 ALTER 不碰 meta，不写回的话
    // `db:info` 会一直报旧版本，下一次启动还会以为库没迁移过、再留一份快照。
    if (schema !== DB_SCHEMA_VERSION) {
      db.prepare(
        "INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(JSON.stringify(DB_SCHEMA_VERSION))
    }
  } catch {
    closeQuietly()
    return null
  }

  const readMeta = (): Record<string, unknown> => {
    const rows = db.prepare('SELECT key, value FROM meta').all() as { key: string; value: string }[]
    const out: Record<string, unknown> = {}
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value)
      } catch {
        // one unreadable scalar must not hide the rest of the library
      }
    }
    return out
  }

  const project = (spec: EntitySpec, library: Library): SpecRow[] => {
    const rows = library[spec.key]
    if (!Array.isArray(rows)) return []
    const out: SpecRow[] = []
    for (const item of rows) {
      if (!isRecord(item) || typeof item.id !== 'string' || !item.id) continue
      out.push({ row: item, values: spec.values(item) })
    }
    return out
  }

  const statements = new Map<string, ReturnType<Database['prepare']>>()

  const statementFor = (key: string, sql: () => string) => {
    let statement = statements.get(key)
    if (!statement) {
      statement = db.prepare(sql())
      statements.set(key, statement)
    }
    return statement
  }

  const writeLibrary = (library: Library): void => {
    const now = new Date().toISOString()
    const tx = db.transaction(() => {
      for (const spec of SPECS) {
        const columns = [...spec.columns, 'updated_at', 'deleted_at']
        const insert = statementFor(
          `${spec.table}:${columns.length}`,
          () =>
            `INSERT INTO ${spec.table} (id, ${columns.join(', ')}, payload)
             VALUES (?, ${columns.map(() => '?').join(', ')}, ?)
             ON CONFLICT(id) DO UPDATE SET
               ${columns.map((column) => `${column} = excluded.${column}`).join(', ')},
               payload = excluded.payload`,
        )
        const rows = project(spec, library)
        const keep = new Set(rows.map(({ row }) => String(row.id)))
        for (const { row, values } of rows) {
          insert.run(
            String(row.id),
            ...values.map((item) => (item === undefined ? null : item)),
            String(row.updatedAt ?? now),
            row.deletedAt ? String(row.deletedAt) : null,
            JSON.stringify(row),
          )
        }

        // The library arrives normalized, i.e. without tombstones. A row the
        // library no longer carries is therefore a deletion, not an omission.
        const existing = db.prepare(`SELECT id FROM ${spec.table}`).all() as { id: string }[]
        const remove = statementFor(`delete:${spec.table}`, () => `DELETE FROM ${spec.table} WHERE id = ?`)
        for (const row of existing) {
          if (!keep.has(row.id)) remove.run(row.id)
        }
      }

      const meta = statementFor(
        'meta',
        () =>
          'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      for (const name of META_KEYS) {
        meta.run(name, JSON.stringify((library as unknown as Record<string, unknown>)[name] ?? null))
      }
      meta.run('schema', JSON.stringify(DB_SCHEMA_VERSION))
    })
    tx()
  }

  const readLibrary = (): Library => {
    const document: Record<string, unknown> = {}
    for (const spec of SPECS) {
      const rows = db.prepare(`SELECT payload FROM ${spec.table} ORDER BY rowid`).all() as {
        payload: string
      }[]
      document[spec.key] = rows.flatMap((row) => {
        try {
          return [JSON.parse(row.payload)]
        } catch {
          return []
        }
      })
    }
    Object.assign(document, readMeta())
    return normalizeLibrary(document)
  }

  return {
    path,
    readLibrary,
    writeLibrary,
    readEntity(table, id) {
      const known = SPECS.some((spec) => spec.table === table)
      if (!known) return null
      const rows = db.prepare(`SELECT payload FROM ${table} WHERE id = ?`).all(id) as { payload: string }[]
      if (!rows.length) return null
      try {
        const parsed: unknown = JSON.parse(rows[0].payload)
        return isRecord(parsed) ? parsed : null
      } catch {
        return null
      }
    },
    find(table, column, value) {
      const known = SPECS.some((spec) => spec.table === table && spec.columns.includes(column))
      if (!known) return []
      const rows = db
        .prepare(`SELECT payload FROM ${table} WHERE ${column} = ? ORDER BY rowid`)
        .all(value) as { payload: string }[]
      return rows.flatMap((row) => {
        try {
          const parsed: unknown = JSON.parse(row.payload)
          return isRecord(parsed) ? [parsed] : []
        } catch {
          return []
        }
      })
    },
    recordAudit(entry) {
      statementFor(
        'audit:insert',
        () => 'INSERT INTO audit (at, action, source, target, detail, result) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(
        entry.at ?? new Date().toISOString(),
        entry.action,
        entry.source ?? null,
        entry.target ?? null,
        entry.detail ?? null,
        entry.result ?? 'ok',
      )
    },
    recentAudit(limit = 50) {
      const count = Math.min(200, Math.max(1, Math.round(Number(limit) || 50)))
      const rows = db
        .prepare('SELECT at, action, source, target, detail, result FROM audit ORDER BY id DESC LIMIT ?')
        .all(count) as AuditEntry[]
      return rows
    },
    auditForTarget(target, limit = 100) {
      const count = Math.min(200, Math.max(1, Math.round(Number(limit) || 100)))
      const rows = db
        .prepare(
          'SELECT at, action, source, target, detail, result FROM audit WHERE target = ? ORDER BY id DESC LIMIT ?',
        )
        .all(target, count) as AuditEntry[]
      return rows
    },
    async info() {
      const rows: Record<string, number> = {}
      for (const spec of SPECS) {
        rows[spec.table] = Number(firstValue(db.prepare(`SELECT COUNT(*) FROM ${spec.table}`).all()) ?? 0)
      }
      let sizeBytes = 0
      try {
        sizeBytes = (await tjs.stat(path)).size
      } catch {
        // the file may be mid-copy; the counts above are enough for the panel
      }
      return {
        path,
        schema: Number(readMeta().schema ?? DB_SCHEMA_VERSION),
        rows,
        sizeBytes,
        journalMode: String(firstValue(db.prepare('PRAGMA journal_mode').all()) ?? ''),
      }
    },
    close() {
      for (const statement of statements.values()) {
        try {
          statement.finalize()
        } catch {
          // already finalized
        }
      }
      statements.clear()
      closeQuietly()
    },
  }
}
