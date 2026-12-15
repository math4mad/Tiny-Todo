/**
 * Stage 31 — the seat lifecycle: which CLI seat a project uses, the model per
 * seat, how much it may do unaided, and the runtime wiring (sessions dir, gate
 * extension, idle reaping). Preferences are per machine, never in the library.
 */
import { ensureGateExtension } from './piGate'
import { probeSeats } from './seats'
import { configureSeatRuntime, reapIdleSeats, savedThreads } from './seatRuntime'
import type { SeatThread } from '../src/shared/seatChat'
import {
  isSeatPolicy,
  normalizeAttached,
  normalizeProjectPolicies,
  policyFor,
  type ProjectPolicies,
  type SeatId,
  type SeatPolicy,
} from '../src/shared/seats'
import {
  normalizeProjectPolicyMap,
  projectPolicyFor,
  type ProjectPolicyMap,
} from '../src/shared/projectPolicy'

/** Stage 31 — CLI agent seats: which project uses which, and the model per seat. */
const SEAT_KEY = 'agents.seats'
/** Stage 31 (S2) — seat sessions: threadKey → CLI session id/file (per machine). */
const SEAT_THREADS_KEY = 'agents.threads'
/** Stage 39 — autopilot bindings: projectId → { seat, prompt } (per machine). */
export const AUTOPILOT_KEY = 'agents.autopilot'

let seatAttached: Record<string, SeatId[]> = {}
let seatModels: Partial<Record<SeatId, string>> = {}
/** S3 — how much each seat may do unaided: read / confirm / trust. */
let seatPolicies: Partial<Record<SeatId, SeatPolicy>> = {}
/** S35 — per-project overrides of the policy above */
let seatProjectPolicies: ProjectPolicies = {}
/** Stage 56 — 统一项目策略：approval + verification，改一次全项目生效 */
let projectPolicy: ProjectPolicyMap = {}

/** The current preferences, as the settings panel and `seats:info` show them. */
export function seatPreferences() {
  return {
    attached: seatAttached,
    models: seatModels,
    policies: seatPolicies,
    projectPolicies: seatProjectPolicies,
    projectPolicy,
  }
}

/**
 * Stage 56 — 某项目里一个 seat 实际生效的权限档位。
 * 统一项目策略优先，其次旧的 per-seat 项目覆盖，再回落全局。
 */
export function effectiveSeatPolicy(seat: SeatId, projectId?: string | null): SeatPolicy {
  if (projectId && projectPolicy[projectId]?.approval) return projectPolicy[projectId].approval as SeatPolicy
  return policyFor(seat, seatPolicies, seatProjectPolicies, projectId)
}

/** 某项目生效的验证要求（默认 required）。 */
export function verificationRequired(projectId?: string | null): boolean {
  return projectPolicyFor(projectPolicy, projectId).verification === 'required'
}

export function seatPolicyValue(seat: SeatId): SeatPolicy {
  return seatPolicies[seat] ?? 'confirm'
}

export function seatModel(seat: SeatId): string | undefined {
  return seatModels[seat]
}

/** Merge one `seats:set` patch into the preferences and persist them. */
export async function applySeatPatch(
  app: TinyApp,
  patch: {
    projectId?: string
    attached?: string[]
    models?: Record<string, string>
    policies?: Record<string, string>
    projectPolicies?: ProjectPolicies
    projectPolicy?: ProjectPolicyMap
  },
) {
  if (typeof patch.projectId === 'string') {
    const seats = normalizeAttached({ [patch.projectId]: patch.attached ?? [] })[patch.projectId] ?? []
    if (seats.length) seatAttached[patch.projectId] = seats
    else delete seatAttached[patch.projectId]
  }
  if (patch.models && typeof patch.models === 'object') {
    for (const [id, value] of Object.entries(patch.models)) {
      if (id !== 'pi' && id !== 'opencode') continue
      if (typeof value === 'string' && value.trim()) seatModels[id as SeatId] = value.trim()
      else delete seatModels[id as SeatId]
    }
  }
  if (patch.policies && typeof patch.policies === 'object') {
    for (const [id, value] of Object.entries(patch.policies)) {
      if (id !== 'pi' && id !== 'opencode') continue
      if (isSeatPolicy(value)) seatPolicies[id as SeatId] = value
      else delete seatPolicies[id as SeatId]
    }
  }
  if (patch.projectPolicies && typeof patch.projectPolicies === 'object') {
    for (const [projectId, value] of Object.entries(patch.projectPolicies)) {
      if (!projectId) continue
      const clean = normalizeProjectPolicies({ [projectId]: value })[projectId]
      if (clean) seatProjectPolicies[projectId] = clean
      else delete seatProjectPolicies[projectId]
    }
  }
  // Stage 56 — 统一项目策略：{ projectId: { approval?, verification? } }
  if (patch.projectPolicy && typeof patch.projectPolicy === 'object') {
    for (const [projectId, value] of Object.entries(patch.projectPolicy)) {
      if (!projectId || !value || typeof value !== 'object') continue
      const clean = normalizeProjectPolicyMap({ [projectId]: value })[projectId]
      if (clean) projectPolicy[projectId] = clean
      else delete projectPolicy[projectId]
    }
  }
  await saveSeats(app)
  return seatPreferences()
}

export async function resolveSeats(app: TinyApp): Promise<void> {
  try {
    const saved = (await app.store.get(SEAT_KEY)) as {
      attached?: unknown
      models?: unknown
      policies?: unknown
    } | null
    seatAttached = normalizeAttached(saved?.attached)
    const models = saved?.models
    seatModels = {}
    if (models && typeof models === 'object') {
      for (const [id, value] of Object.entries(models as Record<string, unknown>)) {
        if ((id === 'pi' || id === 'opencode') && typeof value === 'string' && value.trim()) {
          seatModels[id] = value.trim()
        }
      }
    }
    seatProjectPolicies = normalizeProjectPolicies(
      (saved as { projectPolicies?: unknown } | null)?.projectPolicies,
    )
    projectPolicy = normalizeProjectPolicyMap(
      (saved as { projectPolicy?: unknown } | null)?.projectPolicy,
    )
    const policies = saved?.policies
    seatPolicies = {}
    if (policies && typeof policies === 'object') {
      for (const [id, value] of Object.entries(policies as Record<string, unknown>)) {
        if ((id === 'pi' || id === 'opencode') && isSeatPolicy(value)) seatPolicies[id] = value
      }
    }
  } catch {
    seatAttached = {}
    seatModels = {}
    projectPolicy = {}
  }
}

/** Load the seat sessions and hand everything the runtime needs to the module. */
export async function resolveSeatRuntime(app: TinyApp): Promise<void> {
  const paths = await app.paths()
  let saved: Record<string, SeatThread> = {}
  try {
    const raw = (await app.store.get(SEAT_THREADS_KEY)) as unknown
    if (raw && typeof raw === 'object') {
      for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        const thread = value as Partial<SeatThread>
        if (!thread || (thread.backend !== 'pi' && thread.backend !== 'opencode')) continue
        if (typeof thread.cwd !== 'string' || !thread.cwd) continue
        saved[key] = {
          backend: thread.backend,
          cwd: thread.cwd,
          sessionId: typeof thread.sessionId === 'string' ? thread.sessionId : null,
          sessionPath: typeof thread.sessionPath === 'string' ? thread.sessionPath : null,
          lastAt: typeof thread.lastAt === 'string' ? thread.lastAt : new Date().toISOString(),
        }
      }
    }
  } catch {
    saved = {}
  }
  const probes = await probeSeats(paths.home).catch(() => [])
  const gate = await ensureGateExtension(paths.data)
  // Stage 34 — a seat process is an expensive child: close it after 15 idle
  // minutes. The CLI session stays on disk, so the next prompt resumes it.
  const reap = setInterval(() => {
    const closed = reapIdleSeats(15 * 60_000)
    if (closed > 0) console.log(`todo seat: reaped ${closed} idle session(s)`)
  }, 60_000)
  ;(reap as { unref?: () => void }).unref?.()
  configureSeatRuntime({
    sessionsDir: `${paths.data}/pi-sessions`,
    saved,
    policyFor: (seat) => seatPolicies[seat] ?? 'confirm',
    gatePath: gate?.path ?? null,
    bins: Object.fromEntries(
      probes.filter((seat) => seat.installed && seat.binary).map((seat) => [seat.id, seat.binary as string]),
    ),
    modelFor: (seat) => seatModels[seat],
    log: (message) => console.log(`todo seat: ${message}`),
  })
}

export async function saveSeatThreads(app: TinyApp): Promise<void> {
  try {
    await app.store.set(SEAT_THREADS_KEY, savedThreads())
  } catch {
    // best effort: the session itself is already on disk
  }
}

async function saveSeats(app: TinyApp): Promise<void> {
  try {
    await app.store.set(SEAT_KEY, {
      attached: seatAttached,
      models: seatModels,
      policies: seatPolicies,
      projectPolicies: seatProjectPolicies,
      projectPolicy,
    })
  } catch {
    // the in-memory values stay authoritative for this run
  }
}
