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
import { clampIntervalMinutes, describeMerge, hasPendingChange, syncEndpoint } from '../src/shared/peerSync'
import type { Library } from '../src/shared/types'
import { startPeerServer, type PeerServerHandle } from './peerServer'

export interface PeerSyncHost {
  read: () => Promise<Library>
  write: (library: Library) => Promise<Library>
  onLog?: (message: string) => void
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
  /** the other side */
  peerUrl: string
  peerToken: string
  /** background sync */
  auto: boolean
  intervalMinutes: number
  lastAt: string | null
  lastResult: PeerSyncOutcome | null
}

const KEY = {
  deviceToken: 'sync.token',
  port: 'sync.port',
  peerUrl: 'sync.peerUrl',
  peerToken: 'sync.peerToken',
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
  peerUrl: '',
  peerToken: '',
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
    await app.store.set(KEY.peerUrl, settings.peerUrl)
    await app.store.set(KEY.peerToken, settings.peerToken)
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

  settings = {
    deviceUrl: '',
    deviceToken: token,
    peerUrl: String((await read(KEY.peerUrl)) ?? ''),
    peerToken: String((await read(KEY.peerToken)) ?? ''),
    auto: (await read(KEY.auto)) === true,
    intervalMinutes: clampIntervalMinutes(await read(KEY.interval)),
    lastAt: (await read(KEY.lastAt)) as string | null,
    lastResult: (await read(KEY.lastResult)) as PeerSyncOutcome | null,
  }

  try {
    server = await startPeerServer(
      { read: () => next.read(), merge: (incoming) => mergeIncoming(incoming) },
      token,
      savedPort > 0 ? savedPort : 7318,
    )
    settings.deviceUrl = server.url
    await app.store.set(KEY.port, server.port)
    next.onLog?.(`peer server on ${server.url}`)
  } catch (error) {
    next.onLog?.(`peer server failed: ${error instanceof Error ? error.message : String(error)}`)
  }

  restartAutoSync(app)
}

/** Patch the stored settings; `peerUrl: ''` turns sync off. */
export async function setPeerSettings(
  app: TinyApp,
  patch: Partial<Omit<PeerSettings, 'deviceUrl' | 'deviceToken' | 'lastAt' | 'lastResult'>>,
): Promise<PeerSettings> {
  if (typeof patch.peerUrl === 'string') settings.peerUrl = patch.peerUrl.trim()
  if (typeof patch.peerToken === 'string') settings.peerToken = patch.peerToken.trim()
  if (typeof patch.auto === 'boolean') settings.auto = patch.auto
  if (patch.intervalMinutes !== undefined) settings.intervalMinutes = clampIntervalMinutes(patch.intervalMinutes)
  await save(app)
  restartAutoSync(app)
  return peerSettings()
}

/** Exchange the library with the peer. Never throws: the outcome is data. */
export async function runPeerSync(app: TinyApp, mode: PeerSyncMode = 'both'): Promise<PeerSyncOutcome> {
  const at = new Date().toISOString()
  const fail = (message: string): PeerSyncOutcome => ({ ok: false, mode, message, at })

  if (!host) return fail('Sync is not ready yet')
  const url = settings.peerUrl.trim()
  const token = settings.peerToken.trim()
  if (!url) return fail('No peer URL configured')
  if (!token) return fail('No peer token configured')

  const endpoint = syncEndpoint(url)
  const local = await host.read()
  let merged = local
  let message = 'already in sync'

  try {
    if (mode === 'pull' || mode === 'both') {
      const response = await fetch(endpoint, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15_000),
      })
      if (!response.ok) return fail(`Peer answered ${response.status}`)
      const remote = (await response.json()) as Library
      if (!Array.isArray(remote?.tasks)) return fail('Peer sent no library')
      merged = mergeLibraries(local, remote)
      message = describeMerge(local, merged)
    }

    if (mode === 'push' || (mode === 'both' && hasPendingChange(merged, settings.lastAt))) {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(merged),
        signal: AbortSignal.timeout(15_000),
      })
      if (!response.ok) return fail(`Peer answered ${response.status}`)
      const remote = (await response.json()) as Library
      if (!Array.isArray(remote?.tasks)) return fail('Peer sent no library')
      const pushed = describeMerge(local, remote)
      merged = mergeLibraries(merged, remote)
      if (mode === 'push') message = pushed
    }

    // Persist + hand the page the merged library (one save, one push).
    await host.write(merged)
    const outcome: PeerSyncOutcome = { ok: true, mode, message, at }
    settings.lastAt = at
    settings.lastResult = outcome
    await app.store.set(KEY.lastAt, at)
    await app.store.set(KEY.lastResult, outcome)
    return outcome
  } catch (error) {
    const outcome = fail(error instanceof Error ? error.message : String(error))
    settings.lastResult = outcome
    try {
      await app.store.set(KEY.lastResult, outcome)
    } catch {
      // status is best-effort
    }
    return outcome
  }
}

function restartAutoSync(app: TinyApp): void {
  if (timer) clearTimeout(timer)
  timer = null
  if (!settings.auto || !settings.peerUrl || !settings.peerToken) return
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
