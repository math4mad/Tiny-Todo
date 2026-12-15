// Stage 31 — agent seats.
//
// A “seat” is a real CLI agent this app can drive: `pi` and `opencode`. They
// bring what a plain API call cannot — tools, the project's AGENTS.md as the
// system prompt, their own session history and compaction — so the app does not
// reimplement a prompt or a memory: it just gives them a chair.
//
// A seat belongs to a project (`attached`), and the chat inside a project or a
// task routes `@pi` / `@opencode` to it. S1 (this stage) only shows whether the
// CLI is installed, logged in and running; the routing lands in S2.
import type { MessageKey } from '@/i18n'
import type { ProjectPolicyMap } from './projectPolicy'

export type SeatId = 'pi' | 'opencode'

export const SEAT_IDS: readonly SeatId[] = ['pi', 'opencode'] as const

export interface SeatProbe {
  id: SeatId
  /** short label used in the chip: `pi`, `opencode` */
  label: string
  installed: boolean
  /** `1.8.0` / `2.5.0`, null when the probe failed */
  version: string | null
  /** null = not checked yet (shallow probe) */
  loggedIn: boolean | null
  /** a session started by this app is alive */
  running: boolean
  binary: string | null
  error: string | null
}

/** What the UI needs: the probes plus what the user configured. */
export interface SeatState {
  seats: SeatProbe[]
  /** projectId → attached seat ids */
  attached: Record<string, SeatId[]>
  /** preferred model per seat, passed to the CLI when a session starts */
  models: Partial<Record<SeatId, string>>
  /** S3 — how much the seat may do unaided (global default) */
  policies: Partial<Record<SeatId, SeatPolicy>>
  /** S35 — per-project overrides */
  projectPolicies: ProjectPolicies
  /** Stage 56 — 统一项目策略（approval + verification），一次改动全项目生效 */
  projectPolicy: ProjectPolicyMap
  at: string
}

export const SEAT_LABEL: Record<SeatId, MessageKey> = {
  pi: 'seat.pi',
  opencode: 'seat.opencode',
}

export function isSeatId(value: unknown): value is SeatId {
  return value === 'pi' || value === 'opencode'
}

/** Fixed order and only known ids — what a stored blob is normalised to. */
export function normalizeAttached(raw: unknown): Record<string, SeatId[]> {
  if (!raw || typeof raw !== 'object') return {}
  const out: Record<string, SeatId[]> = {}
  for (const [projectId, ids] of Object.entries(raw as Record<string, unknown>)) {
    if (!projectId || !Array.isArray(ids)) continue
    const seats = [...new Set(ids.filter(isSeatId))]
    if (seats.length) out[projectId] = seats
  }
  return out
}

/**
 * Stage 31 (S3) — how much a seat may do on its own.
 *
 *  read    the CLI only gets read-only tools; nothing can change the folder
 *  confirm every bash / edit / write asks the app first (the gate extension)
 *  trust   no questions: the seat runs with the CLI's own permissions
 */
export type SeatPolicy = 'read' | 'confirm' | 'trust'

export const SEAT_POLICIES: readonly SeatPolicy[] = ['read', 'confirm', 'trust'] as const

export function isSeatPolicy(value: unknown): value is SeatPolicy {
  return value === 'read' || value === 'confirm' || value === 'trust'
}

/** Read-only tool set handed to a `read` seat (pi's tool names). */
export const READ_ONLY_TOOLS = ['read', 'grep', 'find', 'ls'] as const

export interface PiArgsInput {
  sessionsDir: string
  sessionPath?: string | null
  sessionId?: string | null
  threadKey: string
  model?: string
  policy?: SeatPolicy
  gatePath?: string | null
}

/**
 * The argv for a `pi --mode rpc` process.
 *
 * Kept pure so the policy → flags mapping is testable: the difference between a
 * read-only chair and a trusted one is exactly these strings.
 */
export function piArgs(input: PiArgsInput): string[] {
  const args = ['--mode', 'rpc', '--session-dir', input.sessionsDir]
  if (input.sessionPath) args.push('--session', input.sessionPath)
  else if (input.sessionId) args.push('--session', input.sessionId)
  else args.push('--name', input.threadKey.replace(/[^\w.:-]+/g, '-'))
  if (input.model) args.push('--model', input.model)

  const policy = input.policy ?? 'confirm'
  if (policy === 'read') args.push('--tools', READ_ONLY_TOOLS.join(','))
  if (policy === 'confirm' && input.gatePath) args.push('--extension', input.gatePath)
  return args
}

/** `opencode run` argv; `--auto` only when the user chose “trust”. */
export function opencodeArgs(input: {
  sessionId?: string | null
  model?: string
  policy?: SeatPolicy
  text: string
}): string[] {
  const args = ['run', '--format', 'json', '--archived']
  if (input.sessionId) args.push('-s', input.sessionId)
  if (input.model) args.push('-m', input.model)
  if ((input.policy ?? 'confirm') === 'trust') args.push('--auto')
  args.push(input.text)
  return args
}

/** projectId → the policy that project chose for a seat ('' = use the global). */
export type ProjectPolicies = Record<string, Partial<Record<SeatId, SeatPolicy>>>

/**
 * Stage 35 — the policy in force for one seat in one project.
 *
 * A project may tighten or loosen what a seat does there (a scratch project can
 * be `trust`, a repo you care about `read`). Falling back to the global choice
 * keeps the common case one setting.
 */
export function policyFor(
  seat: SeatId,
  global: Partial<Record<SeatId, SeatPolicy>>,
  projectPolicies: ProjectPolicies | undefined,
  projectId: string | null | undefined,
): SeatPolicy {
  const local = projectId ? projectPolicies?.[projectId]?.[seat] : undefined
  return local ?? global[seat] ?? 'confirm'
}

/** Only known project ids / seats / policies survive a stored blob. */
export function normalizeProjectPolicies(raw: unknown): ProjectPolicies {
  if (!raw || typeof raw !== 'object') return {}
  const out: ProjectPolicies = {}
  for (const [projectId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!projectId || !value || typeof value !== 'object') continue
    const entry: Partial<Record<SeatId, SeatPolicy>> = {}
    for (const [seat, policy] of Object.entries(value as Record<string, unknown>)) {
      if ((seat === 'pi' || seat === 'opencode') && isSeatPolicy(policy)) entry[seat] = policy
    }
    if (Object.keys(entry).length) out[projectId] = entry
  }
  return out
}

/** A seat is usable when it is installed; login is a warning, not a blocker. */
export function seatUsable(seat: SeatProbe | undefined): boolean {
  return Boolean(seat?.installed)
}

export function seatStatus(seat: SeatProbe): 'ready' | 'login' | 'missing' | 'running' {
  if (seat.running) return 'running'
  if (!seat.installed) return 'missing'
  if (seat.loggedIn === false) return 'login'
  return 'ready'
}
