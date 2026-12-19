/**
 * P1-1 — assemble the runtime status both /health endpoints and the Settings
 * panel report.
 *
 * The counts come from the modules that already own them (storage, seats,
 * peer sync) instead of a second cache: a health number that drifts from the
 * real state is worse than no number. Nothing here mutates state, and every
 * read is best-effort — a broken library must not take /health down with it.
 */
import { buildHealth, type HealthMcp, type HealthPayload, type HealthRole, type RuntimeStatus } from '../src/shared/health'
import { collectDecisionItems, countDecisionItems } from '../src/shared/decisions'
import { enabledPeers } from '../src/shared/peers'
import { currentLibrary, database, pendingWriteCount } from './storage'
import { peerSettings } from './peerSync'
import { seatStatus } from './seatRuntime'
import { recentRuntimeLogs, runtimeStartedAt } from './runtimeLog'

export interface RuntimeHealthInput {
  version: string
  role?: HealthRole
  /** MCP protocol revision (role 'mcp') or peer protocol number (role 'sync'). */
  protocol?: string | number
  mcp?: Partial<HealthMcp>
}

/** The listener port from `http://host:port`, or null when there is no URL. */
function portOf(url: string): number | null {
  if (!url) return null
  try {
    const port = Number(new URL(url).port)
    return port > 0 ? port : null
  } catch {
    return null
  }
}

/** The picture of "right now" behind both endpoints and the panel. */
export async function runtimeHealth(input: RuntimeHealthInput): Promise<RuntimeStatus> {
  const db = database()
  const info = db ? await db.info().catch(() => null) : null

  let tasks = { open: 0, doing: 0, running: 0 }
  let decisions = { total: 0, review: 0, runFailed: 0, proposalReady: 0 }
  try {
    const library = await currentLibrary()
    const open = library.tasks.filter((task) => !task.deletedAt && !task.completedAt)
    tasks = {
      open: open.length,
      doing: open.filter((task) => task.stage === 'doing').length,
      running: library.agentRuns.filter((run) => run.status === 'running' && !run.deletedAt).length,
    }
    decisions = countDecisionItems(collectDecisionItems(library))
  } catch {
    // the library is the app's problem elsewhere; health still answers
  }

  const peer = peerSettings()
  const seats = seatStatus()
  const payload: HealthPayload = buildHealth({
    role: input.role ?? 'mcp',
    version: input.version,
    protocol: input.protocol,
    startedAt: runtimeStartedAt(),
    schema: info?.schema ?? 0,
    database: { path: info?.path ?? null, sizeBytes: info?.sizeBytes ?? 0, rows: info?.rows ?? {} },
    peer: {
      url: peer.deviceUrl || null,
      port: portOf(peer.deviceUrl),
      peers: enabledPeers(peer.peers).length,
      lastAt: peer.lastAt,
      lastOk: peer.lastResult ? peer.lastResult.ok : null,
    },
    mcp: input.mcp,
    seats: { sessions: seats.sessions, active: seats.active },
    tasks,
    decisions,
    queue: { writes: pendingWriteCount() },
  })

  return { ...payload, logs: recentRuntimeLogs(40) }
}
