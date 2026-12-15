// Stage 31 — the page's handle on agent seats (CLI agents the app can drive).
import { call, isDesktop } from './bridge'
import type { ProjectPolicies, SeatId, SeatState } from '@/shared/seats'
import type { ProjectPolicyMap } from '@/shared/projectPolicy'

const EMPTY: SeatState = {
  seats: [],
  attached: {},
  models: {},
  policies: {},
  projectPolicies: {},
  projectPolicy: {},
  at: '',
}

/**
 * `deep` also asks each CLI who it is logged in as (`pi` reads its auth file,
 * `opencode auth list`). The shallow probe (versions only) is what runs on
 * every render boundary; deep is the refresh button.
 */
export async function seatInfo(deep = false): Promise<SeatState> {
  if (!isDesktop) return EMPTY
  try {
    return await call<SeatState>('seats:info', deep ? { deep: true } : {})
  } catch {
    return EMPTY
  }
}

/** Only the stored parts — `seats` is a probe result, never a stored value. */
export interface SeatsPatch {
  attached: SeatState['attached']
  models: SeatState['models']
  policies: SeatState['policies']
  projectPolicies: SeatState['projectPolicies']
  projectPolicy: ProjectPolicyMap
}

/** Stage 56 — stored policy only (no CLI probes); cheap enough for dispatch paths. */
export interface SeatPoliciesSnapshot {
  policies: SeatState['policies']
  projectPolicies: SeatState['projectPolicies']
  projectPolicy: ProjectPolicyMap
}

export async function seatPolicies(): Promise<SeatPoliciesSnapshot | null> {
  if (!isDesktop) return null
  try {
    return await call<SeatPoliciesSnapshot>('seats:policies')
  } catch {
    return null
  }
}

export async function setSeats(patch: {
  projectId?: string
  attached?: string[]
  models?: Partial<Record<SeatId, string>>
  policies?: Partial<Record<SeatId, string>>
  /** set the policy of one seat inside one project */
  projectPolicies?: ProjectPolicies
  /** Stage 56 — 统一项目策略：改一次全项目生效 */
  projectPolicy?: ProjectPolicyMap
}): Promise<SeatsPatch | null> {
  if (!isDesktop) return null
  try {
    return await call<SeatsPatch>('seats:set', patch)
  } catch {
    return null
  }
}
