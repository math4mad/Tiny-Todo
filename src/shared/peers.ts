// Stage 36 — several peers, not one.
//
// Stage 27 kept a single `peerUrl`, which made a star topology necessary: B and
// C both pointed at A, and B never talked to C. A list removes that: every
// device can name the peers it trusts, and a sync round walks them in order.
//
// Pure helpers here (normalise, migrate the old single peer, endpoint mapping)
// so the rules are testable; the HTTP lives in backend/peerSync.ts.
export interface PeerEntry {
  /** stable id, so reordering or renaming keeps the last result attached */
  id: string
  url: string
  token: string
  enabled: boolean
  lastAt: string | null
  lastResult: { ok: boolean; message: string; at: string } | null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function iso(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/**
 * Read whatever the store holds into a clean list.
 *
 * The Stage 27 shape (`sync.peerUrl` + `sync.peerToken`) is migrated into the
 * first entry once, and the caller then drops the old keys — so a downgrade
 * still finds the pair it wrote.
 */
export function normalizePeers(raw: unknown, legacy?: { url?: unknown; token?: unknown }): PeerEntry[] {
  const out: PeerEntry[] = []
  const seen = new Set<string>()

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue
      const source = item as Record<string, unknown>
      const url = text(source.url)
      if (!url) continue
      const id = text(source.id) || `peer_${out.length + 1}`
      if (seen.has(id)) continue
      seen.add(id)
      const result = source.lastResult as Record<string, unknown> | undefined
      out.push({
        id,
        url,
        token: text(source.token),
        enabled: source.enabled !== false,
        lastAt: iso(source.lastAt),
        lastResult:
          result && typeof result === 'object'
            ? {
                ok: result.ok === true,
                message: text(result.message),
                at: iso(result.at) ?? new Date(0).toISOString(),
              }
            : null,
      })
    }
  }

  const url = text(legacy?.url)
  const token = text(legacy?.token)
  if (out.length === 0 && url) {
    out.push({
      id: 'peer_legacy',
      url,
      token,
      enabled: true,
      lastAt: null,
      lastResult: null,
    })
  }

  return out
}

/** Replace one entry (or append it) and keep the order. */
export function upsertPeer(peers: PeerEntry[], peer: PeerEntry): PeerEntry[] {
  const index = peers.findIndex((item) => item.id === peer.id)
  if (index === -1) return [...peers, peer]
  const next = [...peers]
  next[index] = peer
  return next
}

export function removePeer(peers: PeerEntry[], id: string): PeerEntry[] {
  return peers.filter((peer) => peer.id !== id)
}

export function enabledPeers(peers: PeerEntry[]): PeerEntry[] {
  return peers.filter((peer) => peer.enabled && peer.url.trim().length > 0)
}

/** `ok · already in sync · tasks: +2 ~1` — what the settings row shows. */
export function describePeerRound(results: { id: string; ok: boolean; message: string }[]): string {
  if (results.length === 0) return 'no peer enabled'
  return results
    .map((result) => `${result.ok ? '✓' : '✕'} ${result.message}`)
    .join(' · ')
}

/** Which seats a project may use — used to keep the settings list readable. */
export function peerLabel(peer: PeerEntry): string {
  try {
    return new URL(peer.url).host
  } catch {
    return peer.url
  }
}
