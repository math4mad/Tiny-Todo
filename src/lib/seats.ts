// Stage 31 — the page's handle on agent seats (CLI agents the app can drive).
import { call, isDesktop } from './bridge'
import type { SeatId, SeatState } from '@/shared/seats'

const EMPTY: SeatState = { seats: [], attached: {}, models: {}, policies: {}, at: '' }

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

export async function setSeats(patch: {
  projectId?: string
  attached?: string[]
  models?: Partial<Record<SeatId, string>>
  policies?: Partial<Record<SeatId, string>>
}): Promise<SeatState | null> {
  if (!isDesktop) return null
  try {
    const result = await call<{
      attached: SeatState['attached']
      models: SeatState['models']
      policies: SeatState['policies']
    }>('seats:set', patch)
    return { ...EMPTY, attached: result.attached, models: result.models, policies: result.policies }
  } catch {
    return null
  }
}
