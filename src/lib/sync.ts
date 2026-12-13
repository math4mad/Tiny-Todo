/**
 * Sync orchestration: load once, then persist the store to iCloud Drive
 * (through the backend) on a debounce, and merge in anything another device
 * wrote while we were open.
 */
import { store } from '@/store'
import { entitiesActions } from '@/store/librarySlice'
import { syncActions } from '@/store/syncSlice'
import { selectCounts, selectLibrary } from '@/store/selectors'
import type { Library } from '@/shared/types'
import { emptyLibrary } from '@/shared/types'
import { mergeLibraries, normalizeLibrary } from '@/shared/library'
import { call, isDesktop, on, type LoadResult, type SaveResult } from './bridge'
import { runPeerSync } from './peerSync'

const SAVE_DEBOUNCE = 450
/** A failed save is retried a few times before waiting for the next edit. */
const SAVE_RETRY = 4000
const MAX_RETRIES = 3

/**
 * One canonical serialization for every "did it change?" comparison.
 *
 * Both sides must be normalized first: the page's live library comes out of the
 * entity adapters (insertion order, whatever a reducer just wrote), while a
 * library coming back from the backend has been through `normalizeLibrary`
 * (which re-derives `stage`, prunes tombstones, de-dupes project keys…).
 * Comparing those two shapes directly reports a change on every save, so the
 * page merges the "new" state it already had, which schedules another save —
 * `syncStarted → syncSucceeded → remoteMerged → remoteApplied` forever.
 */
function serialize(library: Library): string {
  return JSON.stringify(normalizeLibrary(library))
}

/** Dev-only: say where two serializations differ, instead of silently looping. */
function reportMismatch(local: string, merged: string): void {
  if (!import.meta.env.DEV) return
  let at = 0
  while (at < local.length && local[at] === merged[at]) at++
  const message =
    `[sync] save came back different (local ${local.length}B, merged ${merged.length}B, ` +
    `first difference at ${at})\n` +
    `  local : …${local.slice(Math.max(0, at - 40), at + 80)}\n` +
    `  merged: …${merged.slice(Math.max(0, at - 40), at + 80)}`
  console.warn(message)
  try {
    ;(window as unknown as { tiny?: { log?: (m: string) => void } }).tiny?.log?.(message)
  } catch {
    // ignore
  }
}

let lastSerialized = ''
let saveTimer: ReturnType<typeof setTimeout> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let failureStreak = 0
let saving = false
let pendingSave = false
let suppressSubscription = false
let started = false

function applyRemote(
  library: Library,
  mode: 'local' | 'browser',
  path: string | null,
  initial = false,
) {
  suppressSubscription = true
  store.dispatch(entitiesActions.remoteMerged(library))
  store.dispatch(syncActions.remoteApplied({ mode, path, initial }))
  suppressSubscription = false
}

function pushSummary() {
  if (!isDesktop) return
  const counts = selectCounts(store.getState())
  void call('summary', {
    today: counts.today,
    overdue: counts.overdue,
    inbox: counts.inbox,
  }).catch(() => {})
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    void flush()
  }, SAVE_DEBOUNCE)
}

/** One bounded retry chain per failure streak — never an endless one. */
function scheduleRetry() {
  if (retryTimer || failureStreak > MAX_RETRIES) return
  retryTimer = setTimeout(() => {
    retryTimer = null
    void flush()
  }, SAVE_RETRY)
}

function clearRetry() {
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = null
}

async function flush() {
  if (saving) {
    pendingSave = true
    return
  }
  saving = true
  store.dispatch(syncActions.syncStarted())
  try {
    const library = selectLibrary(store.getState())
    const localSerialized = serialize(library)
    const result = await call<SaveResult>('save', { library })
    if (!result) {
      store.dispatch(syncActions.syncIdle())
      return
    }

    const merged = normalizeLibrary(result.library)
    const mergedSerialized = JSON.stringify(merged)
    if (mergedSerialized !== localSerialized) {
      reportMismatch(localSerialized, mergedSerialized)
      applyRemote(merged, result.mode, result.path)
    }
    lastSerialized = mergedSerialized
    failureStreak = 0
    clearRetry()
    store.dispatch(
      syncActions.syncSucceeded({
        mode: result.mode,
        path: result.path,
        savedAt: result.savedAt,
      }),
    )
    pushSummary()
  } catch (error) {
    // Do *not* clear `lastSerialized` here. The store subscription compares
    // against it, so an empty value makes the app's own `syncStarted` /
    // `syncFailed` actions look like edits: one failed save then re-scheduled
    // itself forever (`saving → error → saving …`) and hammered the disk.
    failureStreak += 1
    store.dispatch(syncActions.syncFailed(error instanceof Error ? error.message : String(error)))
    scheduleRetry()
  } finally {
    saving = false
    if (pendingSave) {
      pendingSave = false
      scheduleSave()
    }
  }
}

async function handleRemote(payload: unknown) {
  const data = payload as {
    library?: Library
    mode?: 'local' | 'browser'
    path?: string | null
    /** P0-2 — 恢复快照：整体替换，不按更新时间合并。 */
    reset?: boolean
  }
  if (!data?.library) return
  const remote = normalizeLibrary(data.library)
  if (data.reset) {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    clearRetry()
    failureStreak = 0
    lastSerialized = serialize(remote)
    applyRemote(remote, data.mode ?? 'local', data.path ?? null)
    return
  }
  const local = selectLibrary(store.getState())
  const merged = mergeLibraries(local, remote)
  const remoteSerialized = JSON.stringify(remote)
  const mergedSerialized = JSON.stringify(merged)

  applyRemote(merged, data.mode ?? 'local', data.path ?? null)

  if (mergedSerialized !== remoteSerialized) {
    // Local edits were newer than what landed on disk — write the merged
    // result back so the other device sees them too.
    lastSerialized = remoteSerialized
    scheduleSave()
  } else {
    lastSerialized = mergedSerialized
  }
  pushSummary()
}

/**
 * Pull the server's library once and merge it into the page. Used after an
 * agent reply (SSE tells us one landed) so the thread appears immediately
 * instead of waiting for the next poll.
 */
export async function refreshFromServer(): Promise<void> {
  try {
    const result = await call<LoadResult | null>('load')
    if (!result?.library) return
    const remote = normalizeLibrary(result.library)
    const local = selectLibrary(store.getState())
    const merged = mergeLibraries(local, remote)
    if (JSON.stringify(merged) !== JSON.stringify(local)) {
      lastSerialized = JSON.stringify(merged)
      applyRemote(merged, result.mode ?? 'browser', result.path ?? null)
    }
  } catch {
    // offline / backend gone: keep the local copy
  }
}

export async function startSync() {
  if (started) return
  started = true

  try {
    const result = await call<LoadResult | null>('load')
    if (result?.library) {
      const library = normalizeLibrary(result.library)
      applyRemote(library, result.mode, result.path, true)
      lastSerialized = serialize(selectLibrary(store.getState()))
      store.dispatch(
        syncActions.syncSucceeded({
          mode: result.mode,
          path: result.path,
          savedAt: new Date().toISOString(),
        }),
      )
    } else {
      const library = emptyLibrary()
      suppressSubscription = true
      store.dispatch(entitiesActions.hydrate(library))
      suppressSubscription = false
      lastSerialized = serialize(selectLibrary(store.getState()))
      if (result) {
        store.dispatch(
          syncActions.remoteApplied({ mode: result.mode, path: result.path, initial: true }),
        )
      }
      store.dispatch(syncActions.syncIdle())
    }
  } catch (error) {
    store.dispatch(syncActions.syncFailed(error instanceof Error ? error.message : String(error)))
    suppressSubscription = true
    store.dispatch(entitiesActions.hydrate(emptyLibrary()))
    suppressSubscription = false
    lastSerialized = serialize(selectLibrary(store.getState()))
  }

  store.subscribe(() => {
    if (suppressSubscription) return
    const serialized = serialize(selectLibrary(store.getState()))
    if (serialized === lastSerialized) return
    lastSerialized = serialized
    failureStreak = 0
    scheduleSave()
    pushSummary()
  })

  on('sync:remote', (data) => {
    void handleRemote(data)
  })

  if (!isDesktop) {
    // 网页端：轮询同源后端，把其它设备刚落下的改动合并进来。
    const timer = setInterval(async () => {
      if (saving || saveTimer) return
      try {
        const result = await call<LoadResult | null>('load')
        if (!result?.library) return
        const remote = normalizeLibrary(result.library)
        const local = selectLibrary(store.getState())
        const merged = mergeLibraries(local, remote)
        if (serialize(merged) !== serialize(local)) {
          lastSerialized = serialize(merged)
          applyRemote(merged, 'browser', null)
          scheduleSave()
        }
      } catch {
        // 后端未启动时保持本地副本
      }
    }, 4000)
    window.addEventListener('beforeunload', () => clearInterval(timer))
  }

  pushSummary()
}

export async function syncNow() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  // Stage 27: saving is local now; syncing means asking the backend to talk to
  // the peer over the tailnet. The merged library comes back as `sync:remote`,
  // exactly like an agent edit, so there is nothing to merge here.
  await flush()
  if (!isDesktop) return
  try {
    await runPeerSync('both')
  } catch {
    // the outcome stays in Settings; the menu item must not throw
  }
}
