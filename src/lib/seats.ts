// Stage 31 — the page's handle on agent seats (CLI agents the app can drive).
import { call, isDesktop } from './bridge'
import type { ProjectPolicies, SeatId, SeatState } from '@/shared/seats'

const EMPTY: SeatState = {
  seats: [],
  attached: {},
  models: {},
  policies: {},
  projectPolicies: {},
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
}

export async function setSeats(patch: {
  projectId?: string
  attached?: string[]
  models?: Partial<Record<SeatId, string>>
  policies?: Partial<Record<SeatId, string>>
  /** set the policy of one seat inside one project */
  projectPolicies?: ProjectPolicies
}): Promise<SeatsPatch | null> {
  if (!isDesktop) return null
  try {
    return await call<SeatsPatch>('seats:set', patch)
  } catch {
    return null
  }
}
