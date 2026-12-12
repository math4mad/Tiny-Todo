/**
 * The library store: where the JSON export and the SQLite cache live, how they
 * are read/merged/written, and the single write queue every writer shares.
 *
 * Stage 27 — no iCloud Drive any more: the files sit in the app's data folder
 * and devices talk directly over the tailnet (see peerSync.ts). The one-time
 * importLegacyStorage() still copies an old iCloud library across on first run.
 */
import { memoExcerpt, mergeLibraries, normalizeLibrary, withMemoSummaries } from '../src/shared/library'
import type { Library } from '../src/shared/types'
import { openDb, type TodoDb } from './db'
import { decode, exists } from './fsutil'
import { updateTray, type SyncMode } from './tray'

const FILE_NAME = 'todo.json'
/** Stage 13 — the local source of truth, rebuilt from the export when unusable. */
const DB_NAME = 'todo.db'

let syncDir: string | null = null
let syncFile: string | null = null
let syncMode: SyncMode = 'local'
/** the SQLite file lives beside the export, in the same synced folder */
let dbFile: string | null = null
let db: TodoDb | null = null
let writeQueue: Promise<unknown> = Promise.resolve()
/** Last library the page handed us; newer than disk between debounced saves. */
let lastKnown: Library | null = null

export function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task)
  writeQueue = run.catch(() => undefined)
  return run
}

export async function resolveStorage(app: TinyApp): Promise<void> {
  const paths = await app.paths()
  // Stage 27 — no iCloud Drive: the library is local to this machine and the
  // devices talk directly over the tailnet (backend/peerSync.ts).
  syncMode = 'local'
  syncDir = paths.data
  await tjs.makeDir(syncDir, { recursive: true })
  syncFile = `${syncDir}/${FILE_NAME}`
  dbFile = `${syncDir}/${DB_NAME}`
  await importLegacyStorage(paths.home)
}

/**
 * One-time migration: Stage 26 and earlier kept the library in iCloud Drive.
 *
 * Without this, the first launch after the change would see an empty store, the
 * page would draw an empty board, and the next debounced save would overwrite
 * the only copy of the user's data. Copy (never move) the old pair, and leave
 * iCloud exactly as it is so a downgrade still works.
 */
async function importLegacyStorage(home: string): Promise<void> {
  if (!syncFile || !syncDir) return
  if (await exists(syncFile)) return
  const legacyDir = `${home}/Library/Mobile Documents/com~apple~CloudDocs/Todo`
  const legacyJson = `${legacyDir}/${FILE_NAME}`
  if (!(await exists(legacyJson))) {
    console.log('todo: no iCloud library to import', legacyJson)
    return
  }
  try {
    await tjs.copyFile(legacyJson, syncFile)
    console.log('todo: imported the iCloud library into app data', legacyJson)
  } catch (error) {
    console.error('todo: could not import the iCloud library', error)
    return
  }
  // The database is only a cache of the export, but reusing it keeps ids of
  // rows that are already there (and costs one copy).
  const legacyDb = `${legacyDir}/${DB_NAME}`
  try {
    if (await exists(legacyDb)) await tjs.copyFile(legacyDb, `${syncDir}/${DB_NAME}`)
  } catch {
    // the export alone is enough; the db is rebuilt from it
  }
}

interface DiskRead {
  library: Library | null
  raw: string
  corrupt: boolean
}

/** The JSON export — the portable, per-device-mergeable copy of the library. */
export async function readExport(): Promise<DiskRead> {
  if (!syncFile || !(await exists(syncFile))) return { library: null, raw: '', corrupt: false }
  try {
    const raw = decode(await tjs.readFile(syncFile))
    return { library: normalizeLibrary(JSON.parse(raw)), raw, corrupt: false }
  } catch {
    return { library: null, raw: '', corrupt: true }
  }
}

export async function writeExport(library: Library): Promise<void> {
  if (!syncFile) throw new Error('Storage is not ready yet')
  const json = JSON.stringify(library)
  await writeExportFile(syncFile, json)
}

/**
 * Write the export through a *unique* temp name.
 *
 * The old fixed `todo.json.tmp` was a trap: when the rename failed (iCloud used
 * to own this folder, Stage 26 and earlier) the temp file stayed behind, macOS
 * kept it locked, and every later save died on `writeFile(todo.json.tmp)` with
 * EPERM. A fresh name every time cannot get stuck that way.
 */
async function writeExportFile(file: string, json: string): Promise<void> {
  const temp = `${file}.${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.tmp`
  await tjs.writeFile(temp, json)
  try {
    await tjs.rename(temp, file)
  } catch (error) {
    await tjs.remove(temp).catch(() => undefined)
    throw error
  }
}

function hasRows(info: { rows: Record<string, number> }): boolean {
  return Object.values(info.rows).some((count) => count > 0)
}

/**
 * Open the database, and fall back to the export when the file is unusable.
 *
 * The `.db` is a cache of the JSON in exactly this sense: iCloud can hand over a
 * truncated copy of a file another machine wrote, so a failed integrity check
 * quarantines the file (`.unusable-<ts>`, never deleted) and the next start
 * re-imports from `todo.json`. Nothing can be lost on the export side.
 */
export async function openDatabase(): Promise<void> {
  if (!dbFile) return
  db = openDb(dbFile)
  if (!db) {
    const broken = `${dbFile}.unusable-${Date.now()}`
    try {
      await tjs.rename(dbFile, broken)
      console.warn('todo: todo.db unreadable, rebuilt from the export', broken)
    } catch {
      // no file to move: openDb simply could not create one here
    }
    db = openDb(dbFile)
  }
  if (!db) {
    console.error('todo: sqlite unavailable, falling back to the JSON export only')
    return
  }
  const disk = await readExport()
  if (disk.library && !hasRows(await db.info())) {
    db.writeLibrary(disk.library)
    lastKnown = disk.library
    console.log('todo: imported todo.json into todo.db')
  }
}

/**
 * Freshest library: page state beats the database, but the export may hold
 * another device's edits, so it is merged on top of every read.
 */
export async function currentLibrary(): Promise<Library> {
  const disk = await readExport()
  const stored = db ? db.readLibrary() : null
  const base = lastKnown ?? stored
  if (base && disk.library) return mergeLibraries(base, disk.library)
  return base ?? disk.library ?? normalizeLibrary(null)
}

/**
 * Stage 50 — fill in the memo bodies a summary payload left out.
 *
 * The page (and the MCP side) only send what they have; a memo that was never
 * opened arrives as `bodyLoaded: false`. The database is the one place the
 * markdown lives, so read it back before the row is rewritten — writing the
 * summary as-is would store an empty body and lose the memo for good.
 */
function withStoredMemoBodies(library: Library): Library {
  if (!db || !library.memos.some((memo) => !memo.bodyLoaded)) return library
  let changed = false
  const memos = library.memos.map((memo) => {
    if (memo.bodyLoaded) return memo
    const stored = db?.readEntity('memos', memo.id)
    const body = stored && typeof stored.body === 'string' ? stored.body : ''
    if (!body) return memo
    changed = true
    return { ...memo, body, bodyLoaded: true, excerpt: memo.excerpt || memoExcerpt(body) }
  })
  return changed ? { ...library, memos } : library
}

/** Persist to SQLite (one transaction) and then to the export others pull. */
export async function writeToStore(library: Library): Promise<void> {
  const complete = withStoredMemoBodies(library)
  try {
    db?.writeLibrary(complete)
  } catch (error) {
    // The `.db` is only a cache of the export: a database iCloud has locked
    // must not stop the JSON — the portable copy — from landing.
    console.error('todo: sqlite write failed, exporting JSON only', error)
    try {
      db?.close()
    } catch {
      // broken handle: nothing to close
    }
    db = null
  }
  await writeExport(complete)
  lastKnown = complete
}

/** Write, then tell the page (used when the *agent* changed something). */
export async function persist(app: TinyApp, library: Library): Promise<void> {
  await writeToStore(library)
  app.push('sync:remote', {
    library: withMemoSummaries(library),
    path: syncFile,
    mode: syncMode,
    db: db?.path ?? null,
  })
}

/**
 * Mutate the library from the MCP side: merge, write database + export, and
 * push the result to the page so the window reflects the agent's changes.
 */
export async function mutateLibrary(
  app: TinyApp,
  mutate: (library: Library) => Library,
): Promise<Library> {
  return enqueue(async () => {
    const before = await currentLibrary()
    const mutated = mutate(structuredCloneLike(before))
    const incoming = normalizeLibrary(mutated)
    incoming.updatedAt = new Date().toISOString()
    const disk = await readExport()
    const merged = disk.library ? mergeLibraries(disk.library, incoming) : incoming
    await persist(app, merged)
    updateTray(app)
    return merged
  })
}

function structuredCloneLike(library: Library): Library {
  return JSON.parse(JSON.stringify(library)) as Library
}

/** Stage 20 — 把 tiny API 的读写接到同一个 merge 写队列上。 */
export function roomStore(app: TinyApp) {
  return {
    read: currentLibrary,
    write: (mutate: (library: Library) => Library) => mutateLibrary(app, mutate),
  }
}

/* ── Stage 23 — ChatRoom-4-Agent lifecycle ──────────────────────────────── */

/** Where the library lives and what is serving it, for the page and db tools. */
export function storageInfo() {
  return { path: syncFile, dir: syncDir, db: db?.path ?? null, mode: syncMode }
}

/** The open SQLite cache (null when sqlite is unavailable). */
export function database(): TodoDb | null {
  return db
}

/** Set when the page's debounced save is the freshest copy. */
export function setLastKnown(library: Library): void {
  lastKnown = library
}
