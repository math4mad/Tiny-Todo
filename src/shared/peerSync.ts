// Stage 27 — device-to-device sync over the tailnet.
//
// iCloud Drive is gone: two copies of the app find each other on Tailscale and
// exchange the whole library over plain HTTP, entity-merged on both sides. The
// transport is one endpoint on a small server the app already knows how to run,
// so a peer is nothing more than a URL and a bearer token.
//
//   Mac                                  mini
//   ─────────────────────────────────    ────────────────────────────────
//   POST http://mini:7318/sync/library   GET  /sync/library  → our library
//   ← merged library                     → merge + save + push to the page
//
// This module holds the parts both sides agree on and can be unit-tested
// without a network: the endpoint mapping, the interval clamp and "is there
// anything new since the last sync?".
import type { Library } from './types'

/**
 * Turn whatever the user pasted into the sync endpoint.
 *
 * Accepts `http://host:7318`, `http://host:7318/` and the MCP URL the app's own
 * `mcp.json` carries (`http://host:7318/mcp`), because that is the string a
 * user is most likely to have on the clipboard.
 */
export function syncEndpoint(peerUrl: string): string {
  const trimmed = peerUrl.trim().replace(/\/+$/, '')
  const base = trimmed.endsWith('/mcp') ? trimmed.slice(0, -4) : trimmed
  return `${base}/sync/library`
}

/** 1–180 minutes: a peer sync every second is pointless, one a day too rare. */
export function clampIntervalMinutes(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n)) return 15
  return Math.min(180, Math.max(1, Math.round(n)))
}

function time(iso: string | null | undefined): number {
  if (!iso) return 0
  const parsed = Date.parse(iso)
  return Number.isNaN(parsed) ? 0 : parsed
}

/**
 * Is anything newer than the last successful sync?
 *
 * A cheap guard before an HTTP round trip: an app that has not been touched
 * still has to *pull* (the peer may have news), but it need not push.
 */
export function hasPendingChange(library: Library, since: string | null): boolean {
  const at = time(since)
  if (!at) return true
  const newest = [
    library.tasks,
    library.memos,
    library.chatMessages,
    library.projects,
    library.areas,
    library.tags,
    library.skillLinks,
    library.linkCategories,
    library.links,
    library.agentProviders,
    library.agentModels,
    library.agents,
    library.mcpServers,
    library.agentRuns,
    library.rooms,
    library.roomTopics,
    library.roomPosts,
    library.roomAgentCards,
  ].reduce(
    (max, list) =>
      list.reduce((inner, item) => Math.max(inner, time((item as { updatedAt?: string }).updatedAt)), max),
    0,
  )
  return newest > at
}

export interface MergeCounts {
  added: number
  updated: number
}

/**
 * What a merge did, counted per entity kind — the string Settings shows after
 * pressing “Pull” ("tasks: +2 ~1, memos: +1").
 */
export function describeMerge(before: Library, after: Library): string {
  const kinds: [string, keyof Library][] = [
    ['tasks', 'tasks'],
    ['memos', 'memos'],
    ['projects', 'projects'],
    ['tags', 'tags'],
    ['areas', 'areas'],
  ]
  const parts: string[] = []
  for (const [label, key] of kinds) {
    const previous = new Map(
      (before[key] as { id: string }[]).map((item) => [item.id, item]),
    )
    let added = 0
    let updated = 0
    for (const item of after[key] as { id: string }[]) {
      const mine = previous.get(item.id)
      if (!mine) added += 1
      else if (JSON.stringify(mine) !== JSON.stringify(item)) updated += 1
    }
    if (added || updated) parts.push(`${label}: +${added} ~${updated}`)
  }
  return parts.length > 0 ? parts.join(', ') : 'already in sync'
}
