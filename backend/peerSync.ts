// Stage 27 — tailnet sync state machine.
//
// iCloud is not a sync mechanism any more: the library lives in this machine's
// app data, and two instances exchange it directly over Tailscale.
//
//   pull  GET  <peer>/sync/library  → merge ours with theirs, keep the result
//   push  POST <peer>/sync/library  → they merge and answer; we keep that
//   both  pull, then push when the pull changed anything
//
// Every write goes through the caller's `write`, so the page sees the merged
// library immediately (the same `sync:remote` path MCP mutations use) and the
// JSON/SQLite pair on disk stays the local truth.
import { mergeLibraries } from '../src/shared/library'
import { clampIntervalMinutes, hasPendingChange, syncEndpoint } from '../src/shared/peerSync'
import { describePeerRound, enabledPeers, normalizePeers, type PeerEntry } from '../src/shared/peers'
import type { Library } from '../src/shared/types'
import type { RuntimeStatus } from '../src/shared/health'
import { startPeerServer, type PeerServerHandle } from './peerServer'
import { logRuntime } from './runtimeLog'

export interface PeerSyncHost {
  read: () => Promise<Library>
  write: (library: Library) => Promise<Library>
  onLog?: (message: string) => void
  /** P1-1 — the shared snapshot the peer listener answers /health with. */
  health?: () => Promise<RuntimeStatus>
}

export type PeerSyncMode = 'pull' | 'push' | 'both'

export interface PeerSyncOutcome {
  ok: boolean
  mode: PeerSyncMode
  message: string
  at: string
}

export interface PeerSettings {
  /** this device: where peers reach us, and the token they must carry */
  deviceUrl: string
  deviceToken: string
  /** Stage 36 — the peers this device syncs with */
  peers: PeerEntry[]
  /** background sync */
  auto: boolean
  intervalMinutes: number
  lastAt: string | null
  lastResult: PeerSyncOutcome | null
}

const KEY = {
  deviceToken: 'sync.token',
  port: 'sync.port',
  peers: 'sync.peers',
  /** Stage 27's single peer, migrated on first read */
  legacyUrl: 'sync.peerUrl',
  legacyToken: 'sync.peerToken',
  auto: 'sync.auto',
  interval: 'sync.intervalMinutes',
  lastAt: 'sync.lastAt',
  lastResult: 'sync.lastResult',
} as const

let host: PeerSyncHost | null = null
let server: PeerServerHandle | null = null
let settings: PeerSettings = {
  deviceUrl: '',
  deviceToken: '',
  peers: [],
  auto: false,
  intervalMinutes: 15,
  lastAt: null,
  lastResult: null,
}
let timer: ReturnType<typeof setTimeout> | null = null
let running = false

export function peerSettings(): PeerSettings {
  return { ...settings }
}

function makeToken(): string {
  const bytes = new Uint8Array(18)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function mergeIncoming(incoming: unknown): Promise<Library> {
  if (!host) throw new Error('Sync is not ready yet')
  const local = await host.read()
  const remote = (incoming ?? {}) as Library
  if (!Array.isArray(remote.tasks)) throw new Error('Peer sent no library')
  const merged = mergeLibraries(local, remote)
  return host.write(merged)
}

async function save(app: TinyApp): Promise<void> {
  try {
    await app.store.set(KEY.peers, settings.peers)
    await app.store.set(KEY.auto, settings.auto)
    await app.store.set(KEY.interval, settings.intervalMinutes)
  } catch {
    // the in-memory settings stay authoritative for this run
  }
}

/** Read what was saved, mint the device token, and start the listener. */
export async function initPeerSync(app: TinyApp, next: PeerSyncHost): Promise<void> {
  host = next
  const read = async (key: string): Promise<unknown> => {
    try {
      return await app.store.get(key)
    } catch {
      return null
    }
  }

  let token = String((await read(KEY.deviceToken)) ?? '')
  if (token.length < 16) {
    token = makeToken()
    await app.store.set(KEY.deviceToken, token)
  }
  const savedPort = Number(await read(KEY.port))

  const storedPeers = await read(KEY.peers)
  const legacyUrl = await read(KEY.legacyUrl)
  const legacyToken = await read(KEY.legacyToken)
  const peers = normalizePeers(storedPeers, { url: legacyUrl, token: legacyToken })
  if (Array.isArray(storedPeers) === false && peers.length > 0) {
    // first run after Stage 36: keep the pair, drop the old keys
    await app.store.set(KEY.peers, peers)
    await app.store.set(KEY.legacyUrl, '')
    await app.store.set(KEY.legacyToken, '')
  }
  settings = {
    deviceUrl: '',
    deviceToken: token,
    peers,
    auto: (await read(KEY.auto)) === true,
    intervalMinutes: clampIntervalMinutes(await read(KEY.interval)),
    lastAt: (await read(KEY.lastAt)) as string | null,
    lastResult: (await read(KEY.lastResult)) as PeerSyncOutcome | null,
  }

  try {
    server = await startPeerServer(
      { read: () => next.read(), merge: (incoming) => mergeIncoming(incoming), health: next.health },
      token,
      savedPort > 0 ? savedPort : 7318,
    )
    settings.deviceUrl = server.url
    await app.store.set(KEY.port, server.port)
    next.onLog?.(`peer server on ${server.url}`)
    logRuntime('peer', `listening on ${server.url}`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    next.onLog?.(`peer server failed: ${message}`)
    logRuntime('peer', `listener failed: ${message}`, 'error')
  }

  restartAutoSync(app)
}

/** Patch the stored settings; an empty peer list turns sync off. */
export async function setPeerSettings(
  app: TinyApp,
  patch: Partial<Omit<PeerSettings, 'deviceUrl' | 'deviceToken' | 'lastAt' | 'lastResult'>>,
): Promise<PeerSettings> {
  if (Array.isArray(patch.peers)) settings.peers = normalizePeers(patch.peers)
  if (typeof patch.auto === 'boolean') settings.auto = patch.auto
  if (patch.intervalMinutes !== undefined) settings.intervalMinutes = clampIntervalMinutes(patch.intervalMinutes)
  await save(app)
  restartAutoSync(app)
  return peerSettings()
}

/**
 * Exchange the library with every enabled peer, one at a time.
 *
 * Sequential on purpose: the merged result of peer A is what B receives, so a
 * star (B and C both pointing here) converges in one round. A failing peer does
 * not stop the others — its row keeps its own message.
 */
export async function runPeerSync(app: TinyApp, mode: PeerSyncMode = 'both'): Promise<PeerSyncOutcome> {
  const at = new Date().toISOString()
  const fail = (message: string): PeerSyncOutcome => ({ ok: false, mode, message, at })

  if (!host) return fail('Sync is not ready yet')
  const peers = enabledPeers(settings.peers)
  if (peers.length === 0) return fail('No peer configured')

  const results: { id: string; ok: boolean; message: string }[] = []
  let merged = await host.read()

  for (const peer of peers) {
    const token = peer.token.trim()
    if (!token) {
      results.push({ id: peer.id, ok: false, message: 'no token' })
      continue
    }
    const endpoint = syncEndpoint(peer.url)
    try {
      if (mode === 'pull' || mode === 'both') {
        const response = await fetch(endpoint, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(15_000),
        })
        if (!response.ok) throw new Error(`answered ${response.status}`)
        const remote = (await response.json()) as Library
        if (!Array.isArray(remote?.tasks)) throw new Error('sent no library')
        merged = mergeLibraries(merged, remote)
      }

      if (mode === 'push' || (mode === 'both' && hasPendingChange(merged, peer.lastAt))) {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(merged),
          signal: AbortSignal.timeout(15_000),
        })
        if (!response.ok) throw new Error(`answered ${response.status}`)
        const remote = (await response.json()) as Library
        if (!Array.isArray(remote?.tasks)) throw new Error('sent no library')
        merged = mergeLibraries(merged, remote)
      }

      results.push({ id: peer.id, ok: true, message: 'synced' })
      peer.lastAt = at
      peer.lastResult = { ok: true, message: 'synced', at }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      results.push({ id: peer.id, ok: false, message })
      peer.lastResult = { ok: false, message, at }
    }
  }

  // Persist + hand the page the merged library (one save, one push).
  await host.write(merged)
  const ok = results.every((result) => result.ok)
  const outcome: PeerSyncOutcome = {
    ok,
    mode,
    message: describePeerRound(results),
    at,
  }
  settings.lastAt = at
  settings.lastResult = outcome
  logRuntime('peer', `${mode} round: ${outcome.message}`, ok ? 'info' : 'warn')
  await app.store.set(KEY.peers, settings.peers)
  await app.store.set(KEY.lastAt, at)
  await app.store.set(KEY.lastResult, outcome)
  return outcome
}

function restartAutoSync(app: TinyApp): void {
  if (timer) clearTimeout(timer)
  timer = null
  if (!settings.auto || enabledPeers(settings.peers).length === 0) return
  const schedule = (ms: number): void => {
    timer = setTimeout(() => {
      void tick(app).finally(() => {
        timer = null
        schedule(settings.intervalMinutes * 60_000)
      })
    }, ms)
  }
  // one quiet sync shortly after launch, then the configured interval
  schedule(20_000)
}

async function tick(app: TinyApp): Promise<void> {
  if (running) return
  running = true
  try {
    await runPeerSync(app, 'both')
  } catch (error) {
    host?.onLog?.(`auto-sync failed: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    running = false
  }
}

export function stopPeerSync(): void {
  if (timer) clearTimeout(timer)
  timer = null
  void server?.close()
  server = null
}
