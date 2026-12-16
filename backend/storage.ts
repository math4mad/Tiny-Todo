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
import { diffDeletions, diffLifecycle, type AuditSource } from './audit'
import { recordLessons } from './lessons'
import {
  DEFAULT_RETENTION_DAYS,
  dayKey,
  listSnapshots,
  normalizeRetention,
  pruneSnapshots,
  restoreSnapshotFile,
  snapshotDatabase,
  type SnapshotInfo,
} from './backup'
import { DB_SCHEMA_VERSION, openDb, storedSchema, type AuditInput, type TodoDb } from './db'
import { decode, exists } from './fsutil'
import { syncProjectBoards } from './projectBoard'
import { updateTray, type SyncMode } from './tray'

const FILE_NAME = 'todo.json'
/** Stage 13 — the local source of truth, rebuilt from the export when unusable. */
const DB_NAME = 'todo.db'
/** P0-2 — 快照保留天数（设备级设置，存在 app.store 里）。 */
const RETENTION_KEY = 'backup.retentionDays'

let syncDir: string | null = null
let syncFile: string | null = null
let syncMode: SyncMode = 'local'
/** `~` expansion for project board exports; set by resolveStorage(). */
let homeDir = ''
/** the SQLite file lives beside the export, in the same synced folder */
let dbFile: string | null = null
let db: TodoDb | null = null
let writeQueue: Promise<unknown> = Promise.resolve()
/** P1-1 — how many writes are waiting; reported by /health and the panel. */
let pendingWrites = 0
/** Last library the page handed us; newer than disk between debounced saves. */
let lastKnown: Library | null = null

export function enqueue<T>(task: () => Promise<T>): Promise<T> {
  pendingWrites += 1
  const run = writeQueue.then(task, task)
  writeQueue = run.catch(() => undefined)
  void writeQueue.then(() => {
    pendingWrites -= 1
  })
  return run
}

/** Library writes still queued behind the running one. */
export function pendingWriteCount(): number {
  return pendingWrites
}

export async function resolveStorage(app: TinyApp): Promise<void> {
  const paths = await app.paths()
  homeDir = paths.home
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

export interface DiskRead {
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
 * P1-8 — 迁移前留档。
 *
 * `openDb` 的 schema 迁移是就地 ALTER：成功时无感，写坏时没有退路。所以先看
 * 一眼文件里记的版本，比代码旧就先做一份 before-migrate 快照。比代码新的库
 * 不在这里处理——`openDb` 会拒绝它，走 before-rebuild 那条路。
 */
async function snapshotBeforeMigration(file: string): Promise<void> {
  if (!syncDir || !(await exists(file))) return
  const stored = storedSchema(file)
  // 比代码新的库交给 openDb 拒绝（before-rebuild 那条路），这里只看旧库
  if (stored === null || stored >= DB_SCHEMA_VERSION) return
  try {
    const snapshot = await snapshotDatabase(syncDir, file, { label: 'before-migrate' })
    if (snapshot) console.log(`todo: snapshot before migrating schema v${stored} → v${DB_SCHEMA_VERSION}`, snapshot.name)
  } catch (error) {
    console.error('todo: could not snapshot before migrating the schema', error)
  }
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
  await snapshotBeforeMigration(dbFile)
  db = openDb(dbFile)
  if (!db) {
    // P0-2 — 重建前先把坏库原样留档：schema 不匹配或完整性检查失败时，
    // 这份副本可能还能被旧版本或手工修复读回来。
    if (syncDir) {
      try {
        await snapshotDatabase(syncDir, dbFile, { label: 'before-rebuild' })
      } catch (error) {
        console.error('todo: could not snapshot the unusable database', error)
      }
    }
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
export async function currentLibrary(prefetched?: DiskRead): Promise<Library> {
  const disk = prefetched ?? (await readExport())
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
  // Stage 67 — refresh each project's portable `.ProjectTask/board.json`.
  // Best effort: the local database and export are already saved.
  try {
    await syncProjectBoards(complete, homeDir)
  } catch (error) {
    console.error('todo board: export failed', error)
  }
}

/** Write, then tell the page (used when the *agent* changed something). */
export async function persist(
  app: TinyApp,
  library: Library,
  options: { reset?: boolean } = {},
): Promise<void> {
  await writeToStore(library)
  app.push('sync:remote', {
    library: withMemoSummaries(library),
    path: syncFile,
    mode: syncMode,
    db: db?.path ?? null,
    // P0-2 — 恢复快照是一次整体回退：页面要直接替换而不是按时间戳合并，
    // 否则本地更新的行会立刻把旧快照“合并”回来。
    reset: options.reset === true,
  })
}

/**
 * Mutate the library from the MCP side: merge, write database + export, and
 * push the result to the page so the window reflects the agent's changes.
 */
export async function mutateLibrary(
  app: TinyApp,
  mutate: (library: Library) => Library,
  options: { source?: AuditSource } = {},
): Promise<Library> {
  return enqueue(async () => {
    const before = await currentLibrary()
    const mutated = mutate(structuredCloneLike(before))
    const incoming = normalizeLibrary(mutated)
    incoming.updatedAt = new Date().toISOString()
    const disk = await readExport()
    const merged = disk.library ? mergeLibraries(disk.library, incoming) : incoming
    await persist(app, merged)
    recordAuditDiff(before, merged, options.source ?? 'system')
    await recordLessons(app, before, merged)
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

/* ── P0-3 — 破坏性操作审计 ──────────────────────────────────────────────── */

/**
 * 写一条审计。审计只是运维留痕，绝不能因为它失败而回滚真正的写入；
 * 数据库不可用时静默跳过。
 */
export function recordAudit(entry: AuditInput): void {
  if (!db) return
  try {
    db.recordAudit(entry)
  } catch (error) {
    console.error('todo: audit write failed', error)
  }
}

/** 比较一次写入前后，把新出现的删除与卡片生命周期落成审计行。 */
export function recordAuditDiff(before: Library, after: Library, source: AuditSource): void {
  for (const event of [...diffDeletions(before, after, source), ...diffLifecycle(before, after, source)]) {
    recordAudit(event)
  }
}

/* ── P0-2 — 每日快照、保留天数与一键恢复 ───────────────────────────────── */

export interface BackupSummary {
  dir: string | null
  retentionDays: number
  snapshots: SnapshotInfo[]
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function retentionDays(app: TinyApp): Promise<number> {
  try {
    return normalizeRetention(await app.store.get(RETENTION_KEY))
  } catch {
    return DEFAULT_RETENTION_DAYS
  }
}

export async function backupInfo(app: TinyApp): Promise<BackupSummary> {
  return {
    dir: syncDir,
    retentionDays: await retentionDays(app),
    snapshots: syncDir ? await listSnapshots(syncDir) : [],
  }
}

/** 启动时：当天还没有快照就留一份，然后按保留天数清理旧快照。 */
export async function ensureDailySnapshot(app: TinyApp): Promise<void> {
  const dir = syncDir
  const file = dbFile
  if (!dir || !file) return
  try {
    await enqueue(async () => {
      await snapshotDatabase(dir, file)
      await pruneSnapshots(dir, await retentionDays(app))
    })
  } catch (error) {
    // 备份失败不应拦住启动：数据库本身仍然是好的
    console.error('todo: daily snapshot failed', error)
  }
}

/** 设置页的“立即备份”：覆盖当天的日常快照，再清一次旧快照。 */
export async function createSnapshot(app: TinyApp): Promise<BackupSummary> {
  const dir = syncDir
  const file = dbFile
  if (dir && file) {
    await enqueue(async () => {
      await snapshotDatabase(dir, file, { force: true })
      await pruneSnapshots(dir, await retentionDays(app))
    })
    recordAudit({ action: 'db.snapshot', source: 'ui', target: `todo-${dayKey()}.db`, result: 'ok' })
  }
  return backupInfo(app)
}

/** 保留天数改完立刻清理一次，列表马上反映新值。 */
export async function setBackupRetention(app: TinyApp, days: unknown): Promise<BackupSummary> {
  const value = normalizeRetention(days)
  await app.store.set(RETENTION_KEY, value)
  if (syncDir) await pruneSnapshots(syncDir, value)
  return backupInfo(app)
}

export interface RestoreOutcome {
  ok: boolean
  error?: string
  summary: BackupSummary
}

/**
 * 一键恢复：先用当前库留一份 before-restore 副本，再把快照文件换回去。
 *
 * 恢复的是数据库，导出（todo.json）随后立即重写，所以页面、MCP 与同步对端
 * 看到的都是同一份回退后的数据；动作本身写进 audit 表。
 */
export async function restoreFromSnapshot(app: TinyApp, name: string): Promise<RestoreOutcome> {
  const dir = syncDir
  const file = dbFile
  if (!dir || !file) {
    recordAudit({ action: 'db.restore', source: 'ui', target: name, detail: 'storage not ready', result: 'failed' })
    return { ok: false, error: 'Storage is not ready yet', summary: await backupInfo(app) }
  }
  const snapshots = await listSnapshots(dir)
  if (!snapshots.some((snapshot) => snapshot.name === name)) {
    recordAudit({ action: 'db.restore', source: 'ui', target: name, detail: 'snapshot not found', result: 'failed' })
    return { ok: false, error: 'Snapshot not found', summary: await backupInfo(app) }
  }

  try {
    return await enqueue(async () => {
      // 1. 恢复前先给当前库留底（这一步失败就不继续，否则没有退路）
      const safety = await snapshotDatabase(dir, file, { label: 'before-restore' })

      // 2. 关掉句柄，文件级换回
      try {
        db?.close()
      } catch {
        // 句柄已经坏了，关不关都不影响下面的文件替换
      }
      db = null
      try {
        await restoreSnapshotFile(dir, name, file)
      } catch (error) {
        db = openDb(file)
        recordAudit({ action: 'db.restore', source: 'ui', target: name, detail: messageOf(error), result: 'failed' })
        return { ok: false, error: messageOf(error), summary: await backupInfo(app) }
      }

      // 3. 重新打开并回写导出；打不开就用刚才的保险副本还原
      db = openDb(file)
      if (!db) {
        if (safety) await restoreSnapshotFile(dir, safety.name, file).catch(() => undefined)
        db = openDb(file)
        recordAudit({ action: 'db.restore', source: 'ui', target: name, detail: 'snapshot unusable', result: 'failed' })
        return { ok: false, error: 'Snapshot unusable', summary: await backupInfo(app) }
      }

      const library = db.readLibrary()
      await persist(app, library, { reset: true })
      recordAudit({
        action: 'db.restore',
        source: 'ui',
        target: name,
        detail: safety ? `safety=${safety.name}` : null,
        result: 'ok',
      })
      return { ok: true, summary: await backupInfo(app) }
    })
  } catch (error) {
    recordAudit({ action: 'db.restore', source: 'ui', target: name, detail: messageOf(error), result: 'failed' })
    return { ok: false, error: messageOf(error), summary: await backupInfo(app) }
  }
}

