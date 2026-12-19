/**
 * P1-1 — the health contract shared by every status surface.
 *
 * Three readers ask "is this app healthy, and where is it stuck?":
 *
 *   GET /health on the MCP server   (loopback, for agents and scripts)
 *   GET /health on the peer server  (tailnet, for the other device)
 *   设置 → 运行状态                 (the read-only panel in Settings)
 *
 * They all answer with this shape, so a field can be added once and found
 * everywhere. Values are metadata only — ports, paths, counts, timings — never
 * task text, memo bodies or tokens.
 */

export type HealthRole = 'mcp' | 'sync'

export interface HealthDatabase {
  /** `todo.db`, or null when SQLite is unavailable and the JSON export serves. */
  path: string | null
  sizeBytes: number
  /** Row count per table, the same map `db:info` returns. */
  rows: Record<string, number>
}

export interface HealthPeer {
  /** Where peers reach this device; null until the listener is up. */
  url: string | null
  port: number | null
  /** How many peers this device is configured to sync with. */
  peers: number
  lastAt: string | null
  lastOk: boolean | null
}

export interface HealthMcpTools {
  total: number
  enabled: number
  families: number
}

export interface HealthMcp {
  enabled: boolean
  running: boolean
  port: number | null
  /** MCP tool governance summary (no full catalog). */
  tools: HealthMcpTools
}

export interface HealthSeats {
  /** CLI seat threads this launch has opened. */
  sessions: number
  /** Threads with a prompt in flight right now. */
  active: number
}

export interface HealthTasks {
  /** Not completed, not deleted. */
  open: number
  /** Sitting in Doing. */
  doing: number
  /** Agent runs still marked running. */
  running: number
}

export interface HealthQueue {
  /** Library writes waiting behind the current one. */
  writes: number
}

export interface HealthDecisions {
  /** All items waiting in the decisions queue. */
  total: number
  /** Handed-in cards waiting for review. */
  review: number
  /** Doing cards whose latest run failed or was canceled. */
  runFailed: number
  /** Active proposals whose cards are all done. */
  proposalReady: number
  /** Stage 82 — open structured consultation requests. */
  consult: number
}

export interface HealthPayload {
  /** True when the backend is serving a library. */
  ok: boolean
  name: string
  role: HealthRole
  version: string
  /** SQLite schema version; 0 when there is no database. */
  schema: number
  /** MCP protocol revision for role 'mcp', peer protocol number for 'sync'. */
  protocol: string | number
  startedAt: string
  uptimeMs: number
  database: HealthDatabase
  peer: HealthPeer
  mcp: HealthMcp
  seats: HealthSeats
  tasks: HealthTasks
  decisions: HealthDecisions
  queue: HealthQueue
}

/** One line of the in-memory runtime log shown in the panel and in /health. */
export interface RuntimeLogLine {
  at: string
  scope: string
  level: 'info' | 'warn' | 'error'
  message: string
}

/** `/health` and `runtime:status` — the payload plus what happened recently. */
export interface RuntimeStatus extends HealthPayload {
  logs: RuntimeLogLine[]
}

export interface HealthInput {
  role: HealthRole
  version: string
  name?: string
  protocol?: string | number
  /** ISO timestamp of process start; defaults to now (uptime 0). */
  startedAt?: string
  /** Clock injection for tests. */
  now?: number
  schema?: number
  database?: Partial<HealthDatabase>
  peer?: Partial<HealthPeer>
  mcp?: Partial<Omit<HealthMcp, 'tools'>> & { tools?: Partial<HealthMcpTools> }
  seats?: Partial<HealthSeats>
  tasks?: Partial<HealthTasks>
  decisions?: Partial<HealthDecisions>
  queue?: Partial<HealthQueue>
}

function uptimeMs(startedAt: string, now: number): number {
  const started = Date.parse(startedAt)
  if (!Number.isFinite(started)) return 0
  return Math.max(0, now - started)
}

/**
 * Fill a health payload from whatever the caller knows.
 *
 * Every field has an explicit default so the set never changes shape between
 * roles or launches: a stable field set is the point of this module (a monitor
 * should be able to read `database.path` without guarding each key).
 */
export function buildHealth(input: HealthInput): HealthPayload {
  const database: HealthDatabase = {
    path: input.database?.path ?? null,
    sizeBytes: input.database?.sizeBytes ?? 0,
    rows: input.database?.rows ?? {},
  }
  const peer: HealthPeer = {
    url: input.peer?.url ?? null,
    port: input.peer?.port ?? null,
    peers: input.peer?.peers ?? 0,
    lastAt: input.peer?.lastAt ?? null,
    lastOk: input.peer?.lastOk ?? null,
  }
  const mcp: HealthMcp = {
    enabled: input.mcp?.enabled ?? false,
    running: input.mcp?.running ?? false,
    port: input.mcp?.port ?? null,
    tools: {
      total: input.mcp?.tools?.total ?? 0,
      enabled: input.mcp?.tools?.enabled ?? 0,
      families: input.mcp?.tools?.families ?? 0,
    },
  }
  const seats: HealthSeats = {
    sessions: input.seats?.sessions ?? 0,
    active: input.seats?.active ?? 0,
  }
  const tasks: HealthTasks = {
    open: input.tasks?.open ?? 0,
    doing: input.tasks?.doing ?? 0,
    running: input.tasks?.running ?? 0,
  }
  const decisions: HealthDecisions = {
    total: input.decisions?.total ?? 0,
    review: input.decisions?.review ?? 0,
    runFailed: input.decisions?.runFailed ?? 0,
    proposalReady: input.decisions?.proposalReady ?? 0,
    consult: input.decisions?.consult ?? 0,
  }
  const queue: HealthQueue = { writes: input.queue?.writes ?? 0 }
  const startedAt = input.startedAt ?? new Date(input.now ?? Date.now()).toISOString()

  return {
    // Serving a library is the one thing every other field is about.
    ok: database.path !== null,
    name: input.name ?? (input.role === 'mcp' ? 'todo' : 'todo-sync'),
    role: input.role,
    version: input.version,
    protocol: input.protocol ?? 1,
    schema: input.schema ?? 0,
    startedAt,
    uptimeMs: uptimeMs(startedAt, input.now ?? Date.now()),
    database,
    peer,
    mcp,
    seats,
    tasks,
    decisions,
    queue,
  }
}
