import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildHealth,
  type HealthPayload,
  type HealthRole,
  type RuntimeStatus,
} from '../src/shared/health'
import {
  clearRuntimeLogs,
  logRuntime,
  recentRuntimeLogs,
  runtimeStartedAt,
  runtimeUptimeMs,
} from '../backend/runtimeLog'

/**
 * P1-1 — the /health contract.
 *
 * Both listeners (MCP on loopback, peer on the tailnet) and 设置 → 运行状态 read
 * from `buildHealth`. The point of these tests is the *shape*: a monitor must
 * never have to guard a key because one role or launch omitted it.
 */

const ROLES: HealthRole[] = ['mcp', 'sync']

/** Top-level keys plus one level of nesting, so nested drift fails too. */
function shapeOf(payload: HealthPayload): Record<string, string[]> {
  const shape: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(payload)) {
    shape[key] =
      value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).sort() : []
  }
  return shape
}

describe('buildHealth', () => {
  it('gives every role the same field set, nested objects included', () => {
    const shapes = ROLES.map((role) => shapeOf(buildHealth({ role, version: '1.2.3' })))
    expect(shapes[0]).toEqual(shapes[1])
    expect(Object.keys(shapes[0])).toEqual(
      expect.arrayContaining([
        'ok',
        'name',
        'role',
        'version',
        'protocol',
        'schema',
        'startedAt',
        'uptimeMs',
        'database',
        'peer',
        'mcp',
        'seats',
        'tasks',
        'decisions',
        'queue',
      ]),
    )
  })

  it('reports ok only when a database path is known', () => {
    expect(buildHealth({ role: 'mcp', version: '1' }).ok).toBe(false)
    expect(buildHealth({ role: 'mcp', version: '1', database: { path: '/tmp/todo.db' } }).ok).toBe(
      true,
    )
  })

  it('names the two listeners apart and keeps the caller protocol', () => {
    const mcp = buildHealth({ role: 'mcp', version: '1', protocol: '2025-06-18' })
    const sync = buildHealth({ role: 'sync', version: '1', protocol: 1 })
    expect(mcp.name).toBe('todo')
    expect(sync.name).toBe('todo-sync')
    expect(mcp.protocol).toBe('2025-06-18')
    expect(sync.protocol).toBe(1)
  })

  it('passes the counters through untouched', () => {
    const payload = buildHealth({
      role: 'mcp',
      version: '2.0.0',
      schema: 7,
      database: { path: '/db', sizeBytes: 2048, rows: { tasks: 3 } },
      peer: { url: 'http://100.64.0.2:7318', port: 7318, peers: 2, lastAt: '2026-01-01T00:00:00.000Z', lastOk: false },
      mcp: {
        enabled: true,
        running: true,
        port: 7317,
        tools: { total: 63, enabled: 62, families: 11 },
      },
      seats: { sessions: 2, active: 1 },
      tasks: { open: 9, doing: 2, running: 1 },
      decisions: { total: 4, review: 2, runFailed: 1, proposalReady: 1, consult: 0 },
      queue: { writes: 4 },
    })
    expect(payload.schema).toBe(7)
    expect(payload.database).toEqual({
      path: '/db',
      sizeBytes: 2048,
      rows: { tasks: 3 },
    })
    expect(payload.peer.port).toBe(7318)
    expect(payload.peer.lastOk).toBe(false)
    expect(payload.mcp).toEqual({
      enabled: true,
      running: true,
      port: 7317,
      tools: { total: 63, enabled: 62, families: 11 },
    })
    expect(payload.seats).toEqual({ sessions: 2, active: 1 })
    expect(payload.tasks).toEqual({ open: 9, doing: 2, running: 1 })
    expect(payload.decisions).toEqual({ total: 4, review: 2, runFailed: 1, proposalReady: 1, consult: 0 })
    expect(payload.queue).toEqual({ writes: 4 })
  })

  it('derives uptime from startedAt and never goes negative on clock skew', () => {
    const start = Date.parse('2026-01-01T00:00:00.000Z')
    const ahead = buildHealth({
      role: 'mcp',
      version: '1',
      startedAt: '2026-01-01T00:00:00.000Z',
      now: start + 90_000,
    })
    expect(ahead.uptimeMs).toBe(90_000)

    const behind = buildHealth({
      role: 'mcp',
      version: '1',
      startedAt: '2026-01-01T00:02:00.000Z',
      now: start,
    })
    expect(behind.uptimeMs).toBe(0)
  })

  it('defaults the optional counters to zeros rather than undefined', () => {
    const payload = buildHealth({ role: 'mcp', version: '1' })
    expect(payload.database.rows).toEqual({})
    expect(payload.mcp).toEqual({
      enabled: false,
      running: false,
      port: null,
      tools: { total: 0, enabled: 0, families: 0 },
    })
    expect(payload.peer).toEqual({ url: null, port: null, peers: 0, lastAt: null, lastOk: null })
    expect(payload.seats).toEqual({ sessions: 0, active: 0 })
    expect(payload.tasks).toEqual({ open: 0, doing: 0, running: 0 })
    expect(payload.decisions).toEqual({ total: 0, review: 0, runFailed: 0, proposalReady: 0, consult: 0 })
    expect(payload.queue).toEqual({ writes: 0 })
  })
})

describe('runtime log', () => {
  beforeEach(() => clearRuntimeLogs())

  it('returns the newest lines first', () => {
    logRuntime('boot', 'first')
    logRuntime('mcp', 'second')
    logRuntime('peer', 'third', 'warn')

    const lines = recentRuntimeLogs()
    expect(lines.map((line) => line.message)).toEqual(['third', 'second', 'first'])
    expect(lines[0].level).toBe('warn')
  })

  it('caps the buffer so a busy launch cannot grow it without bound', () => {
    for (let index = 0; index < 260; index += 1) logRuntime('mcp', `call ${index}`)

    const all = recentRuntimeLogs(1000)
    expect(all).toHaveLength(200)
    expect(all[0].message).toBe('call 259')
    expect(all.at(-1)?.message).toBe('call 60')
  })

  it('honours the requested limit', () => {
    for (let index = 0; index < 10; index += 1) logRuntime('seat', `run ${index}`)
    expect(recentRuntimeLogs(3).map((line) => line.message)).toEqual(['run 9', 'run 8', 'run 7'])
  })

  it('reports a parseable start time and a non-negative uptime', () => {
    expect(Number.isFinite(Date.parse(runtimeStartedAt()))).toBe(true)
    expect(runtimeUptimeMs()).toBeGreaterThanOrEqual(0)
  })
})

describe('RuntimeStatus', () => {
  it('is the payload plus the log lines the panel renders', () => {
    const status: RuntimeStatus = {
      ...buildHealth({ role: 'mcp', version: '1' }),
      logs: [{ at: '2026-01-01T00:00:00.000Z', scope: 'boot', level: 'info', message: 'ready' }],
    }
    expect(status.logs).toHaveLength(1)
    expect(status.database.rows).toEqual({})
  })
})
