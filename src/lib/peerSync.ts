// Stage 27 — the page's handle on tailnet sync.
//
// iCloud is gone: this device stores the library locally and exchanges it with
// one peer over Tailscale. Everything here is a thin typed wrapper — the merge,
// the retry timing and the HTTP live in backend/peerSync.ts.
import { call, isDesktop } from './bridge'
import type { PeerEntry } from '@/shared/peers'

export type PeerSyncMode = 'pull' | 'push' | 'both'

export interface PeerSyncOutcome {
  ok: boolean
  mode: PeerSyncMode
  message: string
  at: string
}

export interface PeerSettings {
  /** this device: where peers reach it, and the token they must carry */
  deviceUrl: string
  deviceToken: string
  /** Stage 36 — every peer this device syncs with */
  peers: PeerEntry[]
  /** background sync on/off and how often */
  auto: boolean
  intervalMinutes: number
  lastAt: string | null
  lastResult: PeerSyncOutcome | null
}

const EMPTY: PeerSettings = {
  deviceUrl: '',
  deviceToken: '',
  peers: [],
  auto: false,
  intervalMinutes: 15,
  lastAt: null,
  lastResult: null,
}

export async function peerInfo(): Promise<PeerSettings> {
  if (!isDesktop) return EMPTY
  try {
    return { ...EMPTY, ...(await call<PeerSettings>('sync:info')) }
  } catch {
    return EMPTY
  }
}

export async function setPeer(
  patch: Partial<Pick<PeerSettings, 'peers' | 'auto' | 'intervalMinutes'>>,
): Promise<PeerSettings> {
  if (!isDesktop) return EMPTY
  return { ...EMPTY, ...(await call<PeerSettings>('sync:setPeer', patch)) }
}

export async function runPeerSync(mode: PeerSyncMode = 'both'): Promise<PeerSyncOutcome> {
  if (!isDesktop) {
    return { ok: false, mode, message: 'Desktop only', at: new Date().toISOString() }
  }
  try {
    return await call<PeerSyncOutcome>('sync:run', { mode })
  } catch (error) {
    return {
      ok: false,
      mode,
      message: error instanceof Error ? error.message : String(error),
      at: new Date().toISOString(),
    }
  }
}
