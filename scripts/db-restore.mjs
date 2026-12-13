#!/usr/bin/env node
/**
 * P1-8 — 数据迁移演练与回滚脚本。
 *
 * 三个子命令：
 *   list                       列出数据目录里的快照（只读）
 *   restore <name> [--apply]   预演 / 执行一次文件级回滚（默认 dry-run）
 *   drill                      在临时目录里完整演练：旧库迁移 → 迁移前快照 →
 *                              删库 → 从快照恢复，并校验 todo.json 与 todo.db 一致
 *
 * 脚本不重写恢复逻辑：它把真实的 `backend/storage.ts` 打包进 Node 运行，只把
 * `tjs:sqlite` 换成本机 Node 自带的 `node:sqlite`。也就是说演练跑的就是应用里
 * 那条 openDb / restoreFromSnapshot 路径，而不是一份平行实现。
 *
 * 用法：
 *   node scripts/db-restore.mjs drill
 *   node scripts/db-restore.mjs list [--dir <数据目录>]
 *   node scripts/db-restore.mjs restore todo-20261213.db --apply
 */
import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import fsp from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const ROOT = path.join(import.meta.dirname, '..')

/** tjs:sqlite 的 shim：只补齐 tjs 与 node:sqlite 之间的 API 形状差异。 */
const SHIM_SOURCE = `
import { DatabaseSync } from 'node:sqlite'

export class Database {
  #db
  constructor(path) {
    this.#db = new DatabaseSync(path)
  }
  exec(sql) {
    this.#db.exec(sql)
  }
  prepare(sql) {
    const statement = this.#db.prepare(sql)
    return {
      all: (...args) => statement.all(...args).map((row) => ({ ...row })),
      run: (...args) => {
        const result = statement.run(...args)
        return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid }
      },
      finalize: () => {},
    }
  }
  transaction(fn) {
    return () => {
      this.#db.exec('BEGIN')
      try {
        const result = fn()
        this.#db.exec('COMMIT')
        return result
      } catch (error) {
        try {
          this.#db.exec('ROLLBACK')
        } catch {
          // 事务已经回滚
        }
        throw error
      }
    }
  }
  close() {
    this.#db.close()
  }
}
`

const TABLES = ['tasks', 'memos', 'projects', 'tags']

const defaultDataDir = () =>
  process.platform === 'darwin'
    ? path.join(homedir(), 'Library', 'Application Support', 'com.todo.desktop')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config'), 'com.todo.desktop')

/** 把真实后端打进临时目录，并把 tjs:sqlite 别名到 shim。 */
async function bundle() {
  const dir = mkdtempSync(path.join(tmpdir(), 'todo-db-restore-'))
  const shim = path.join(dir, 'sqlite-shim.mjs')
  writeFileSync(shim, SHIM_SOURCE)
  const entry = path.join(dir, 'entry.ts')
  writeFileSync(
    entry,
    [
      `export * from ${JSON.stringify(path.join(ROOT, 'backend', 'storage.ts'))}`,
      `export { DB_SCHEMA_VERSION, storedSchema } from ${JSON.stringify(path.join(ROOT, 'backend', 'db.ts'))}`,
      `export { listSnapshots } from ${JSON.stringify(path.join(ROOT, 'backend', 'backup.ts'))}`,
    ].join('\n'),
  )
  const outfile = path.join(dir, 'bundle.mjs')
  await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'neutral',
    format: 'esm',
    external: ['tjs:*', 'node:sqlite'],
    alias: { 'tjs:sqlite': shim },
    outfile,
    logLevel: 'warning',
  })
  return { dir, outfile }
}

/** 最小 tjs 全局：存储层用到的文件 API 全部直接落到 node:fs。 */
function installTjs() {
  globalThis.tjs = {
    env: { HOME: homedir(), PATH: process.env.PATH || '/usr/bin:/bin' },
    async stat(target) {
      const info = await fsp.stat(target)
      return { size: info.size, mtime: info.mtime.toISOString(), isDirectory: info.isDirectory() }
    },
    makeDir: (target) => fsp.mkdir(target, { recursive: true }),
    async readFile(target) {
      return new Uint8Array(await fsp.readFile(target))
    },
    writeFile: (target, data) => fsp.writeFile(target, data),
    rename: (from, to) => fsp.rename(from, to),
    remove: (target) => fsp.rm(target, { force: true }),
    copyFile: (from, to) => fsp.copyFile(from, to),
    async readDir(dir) {
      const entries = await fsp.readdir(dir, { withFileTypes: true })
      return {
        async *[Symbol.asyncIterator]() {
          for (const entry of entries) yield { name: entry.name, isFile: entry.isFile() }
        },
        close: async () => {},
      }
    },
    spawn() {
      throw new Error('no child processes in db-restore')
    },
    serve({ port }) {
      return { port: port || 45999, close: async () => {} }
    },
  }
}

/** 假 app：persist / backupInfo 只用到 store、paths、push。 */
function fakeApp(dataDir, events = []) {
  const store = new Map()
  return {
    store: {
      get: async (key) => store.get(key) ?? null,
      set: async (key, value) => void store.set(key, value),
    },
    paths: async () => ({ data: dataDir, home: homedir(), cache: path.join(dataDir, '.cache') }),
    info: async () => ({ version: '0.0.0-db-restore' }),
    system: {
      locale: async () => ({ language: 'zh' }),
      os: () => process.platform,
      isMacOS: () => process.platform === 'darwin',
    },
    push: (channel, payload) => events.push([channel, payload]),
    tray: { set: () => {} },
    badge: () => {},
    menu: { set: () => {} },
    window: () => ({ show() {}, hide() {} }),
    show() {},
    quit() {},
    setHideOnClose() {},
    shell: { reveal: async () => {}, open: async () => {} },
  }
}

async function loadBackend(outfile) {
  installTjs()
  return import(pathToFileURL(outfile).href)
}

function countOf(db, table) {
  try {
    return Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n)
  } catch {
    return null
  }
}

function idsOfRows(db, table) {
  try {
    return db.prepare(`SELECT id FROM ${table} ORDER BY id`).all().map((row) => String(row.id))
  } catch {
    return []
  }
}

/** 直接读一个 .db 文件：schema 版本、各表行数、id 列表。 */
function inspect(file, { readOnly = true } = {}) {
  const db = new DatabaseSync(file, { readOnly })
  try {
    let schema = null
    try {
      schema = Number(JSON.parse(db.prepare("SELECT value FROM meta WHERE key = 'schema'").get().value))
    } catch {
      schema = null
    }
    const counts = {}
    const ids = {}
    for (const table of TABLES) {
      counts[table] = countOf(db, table)
      ids[table] = idsOfRows(db, table)
    }
    return { schema, counts, ids }
  } finally {
    db.close()
  }
}

const sameIds = (a = [], b = []) => JSON.stringify(a) === JSON.stringify(b)

function readExportJson(dataDir) {
  const file = path.join(dataDir, 'todo.json')
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function exportIds(json, key) {
  return Array.isArray(json?.[key]) ? json[key].map((item) => String(item.id)).sort() : []
}

/* ── list ────────────────────────────────────────────────────────────────── */

async function listCommand(dataDir) {
  const { outfile } = await bundle()
  const backend = await loadBackend(outfile)
  const snapshots = await backend.listSnapshots(dataDir)
  if (!snapshots.length) {
    console.log(`没有快照：${dataDir}`)
    return 0
  }
  console.log(`${dataDir}`)
  for (const snapshot of snapshots) {
    const kind = snapshot.label ?? 'daily'
    console.log(`  ${snapshot.name}  ${(snapshot.sizeBytes / 1024).toFixed(1)} KB  ${kind}`)
  }
  return 0
}

/* ── restore（默认 dry-run）──────────────────────────────────────────────── */

async function restoreCommand(dataDir, name, apply) {
  const snapshotPath = path.join(dataDir, name)
  if (!existsSync(snapshotPath)) {
    console.error(`快照不存在：${snapshotPath}`)
    return 1
  }

  const snapshot = inspect(snapshotPath)
  const current = readExportJson(dataDir)
  console.log(`快照 ${name}`)
  console.log(`  schema v${snapshot.schema ?? '?'}`)
  for (const table of TABLES) console.log(`  ${table.padEnd(8)} ${snapshot.counts[table] ?? '-'}`)

  if (current) {
    for (const key of ['tasks', 'memos']) {
      const before = exportIds(current, key)
      const after = snapshot.ids[key] ?? []
      const drops = before.filter((id) => !after.includes(id))
      const adds = after.filter((id) => !before.includes(id))
      const parts = []
      if (drops.length) parts.push(`回退掉 ${drops.length} 条（${drops.slice(0, 5).join(', ')}${drops.length > 5 ? ' …' : ''}）`)
      if (adds.length) parts.push(`恢复出 ${adds.length} 条（${adds.slice(0, 5).join(', ')}${adds.length > 5 ? ' …' : ''}）`)
      console.log(`  ${key}：${parts.length ? parts.join('，') : '与 todo.json 一致'}`)
    }
  } else {
    console.log('  todo.json 不存在：恢复会从快照重新导出整库')
  }

  if (!apply) {
    console.log('预演结束：没有改动任何文件。确认后加 --apply 执行。')
    return 0
  }

  console.log('正在恢复（应用若在运行，请先退出，避免旧句柄把恢复结果覆盖回去）…')
  const { outfile } = await bundle()
  const backend = await loadBackend(outfile)
  const app = fakeApp(dataDir)
  await backend.resolveStorage(app)
  await backend.openDatabase()
  const outcome = await backend.restoreFromSnapshot(app, name)
  if (!outcome.ok) {
    console.error(`恢复失败：${outcome.error}`)
    return 1
  }

  // 恢复后一致性：数据库里的行与刚写回的 todo.json 必须对得上。
  const db = backend.database()
  const dbLibrary = db ? db.readLibrary() : null
  const json = readExportJson(dataDir)
  const consistent =
    dbLibrary && json
      ? sameIds(dbLibrary.tasks.map((item) => String(item.id)).sort(), exportIds(json, 'tasks')) &&
        sameIds(dbLibrary.memos.map((item) => String(item.id)).sort(), exportIds(json, 'memos'))
      : false
  console.log(`已恢复 ${name}：tasks ${json?.tasks?.length ?? '?'} / memos ${json?.memos?.length ?? '?'}`)
  if (!consistent) {
    console.error('恢复后 todo.db 与 todo.json 不一致')
    return 1
  }
  return 0
}

/* ── drill ───────────────────────────────────────────────────────────────── */

const task = (id, title, now) => ({
  id,
  title,
  notes: '',
  status: 'open',
  stage: 'todo',
  projectId: null,
  tagIds: [],
  when: null,
  deadline: null,
  priority: 2,
  checklist: [],
  repeat: null,
  pinned: false,
  reviewAt: null,
  sourceTaskId: null,
  sourceMemoId: null,
  order: 1,
  commit: '',
  machine: '',
  model: '',
  createdAt: now,
  updatedAt: now,
  completedAt: null,
  deletedAt: null,
})

/** 手写一个 v2 库：tasks 没有 proposal_id，audit 没有 result。 */
function writeOldDatabase(file, now) {
  const oldTask = task('task_drill', '迁移演练', now)
  const oldMemo = {
    id: 'memo_drill',
    taskId: 'task_drill',
    title: '旧备忘录',
    body: '# 旧库\n迁移前留下的正文',
    bodyLoaded: true,
    excerpt: '旧库 迁移前留下的正文',
    pinned: false,
    order: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }
  const db = new DatabaseSync(file)
  try {
    db.exec(`
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY, project_id TEXT, stage TEXT, status TEXT, when_key TEXT,
        completed_at TEXT, ord REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
        deleted_at TEXT, payload TEXT NOT NULL
      );
      CREATE TABLE memos (
        id TEXT PRIMARY KEY, task_id TEXT, pinned INTEGER NOT NULL DEFAULT 0,
        ord REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, deleted_at TEXT,
        payload TEXT NOT NULL
      );
      CREATE TABLE audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, action TEXT NOT NULL,
        source TEXT, target TEXT, detail TEXT
      );
    `)
    const meta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)')
    meta.run('schema', '2')
    meta.run('version', JSON.stringify(1))
    db.prepare(
      'INSERT INTO tasks (id, stage, status, ord, updated_at, payload) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(oldTask.id, oldTask.stage, oldTask.status, 1, now, JSON.stringify(oldTask))
    db.prepare(
      'INSERT INTO memos (id, task_id, pinned, ord, updated_at, payload) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(oldMemo.id, oldMemo.taskId, 0, 1, now, JSON.stringify(oldMemo))
  } finally {
    db.close()
  }
  return { tasks: [oldTask], memos: [oldMemo] }
}

async function drillCommand() {
  const work = mkdtempSync(path.join(tmpdir(), 'todo-db-drill-'))
  const dataDir = path.join(work, 'data')
  mkdirSync(dataDir, { recursive: true })

  let failed = 0
  const check = (label, ok, extra) => {
    if (!ok) failed += 1
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra === undefined ? '' : ` — ${JSON.stringify(extra)}`}`)
  }

  try {
    const { outfile } = await bundle()
    const backend = await loadBackend(outfile)
    const now = new Date().toISOString()

    // 1. 造一个 v2 库 + 对应的 todo.json，模拟升级前的设备。
    const seed = writeOldDatabase(path.join(dataDir, 'todo.db'), now)
    writeFileSync(
      path.join(dataDir, 'todo.json'),
      JSON.stringify({ version: 1, updatedAt: now, tasks: seed.tasks, memos: seed.memos }),
    )
    check('fixture is schema v2', backend.storedSchema(path.join(dataDir, 'todo.db')) === 2)

    // 2. 正常启动：迁移前留档，然后就地迁移到当前版本。
    const app = fakeApp(dataDir)
    await backend.resolveStorage(app)
    await backend.openDatabase()
    const db = backend.database()
    check('openDatabase() opens the old file', Boolean(db))
    const info = await db.info()
    check(`migration lands on schema v${backend.DB_SCHEMA_VERSION}`, info.schema === backend.DB_SCHEMA_VERSION, info.schema)
    check('migration keeps the old rows', info.rows.tasks === 1 && info.rows.memos === 1, info.rows)

    const before = (await backend.listSnapshots(dataDir)).find((item) => item.label === 'before-migrate')
    check('a before-migrate snapshot exists', Boolean(before), before?.name)
    check(
      'the snapshot still holds the old schema',
      before ? backend.storedSchema(before.path) === 2 : false,
    )

    // 3. 迁移之后继续写：回滚到 before-migrate 应该把新增的行回退掉。
    await backend.mutateLibrary(app, (library) => ({
      ...library,
      tasks: [...library.tasks, task('task_after', '迁移后新增', now)],
    }))
    check('the drifted row is written', (await backend.currentLibrary()).tasks.length === 2)

    const rolled = await backend.restoreFromSnapshot(app, before.name)
    check('restoreFromSnapshot() reports ok', rolled.ok === true, rolled.error)
    const afterRollback = await backend.currentLibrary()
    check(
      'the rollback drops the drifted row',
      afterRollback.tasks.length === 1 && afterRollback.tasks[0].id === 'task_drill',
      afterRollback.tasks.map((item) => item.id),
    )
    const rollbackJson = readExportJson(dataDir)
    check('the export follows the rollback', rollbackJson?.tasks?.length === 1 && rollbackJson?.memos?.length === 1)

    // 4. 日常快照 + 删库恢复：文件没了也能从快照回到 todo.db 与 todo.json。
    const daily = await backend.createSnapshot(app)
    const dailySnapshot = daily.snapshots.find((item) => item.label === null)
    check('createSnapshot() writes a daily snapshot', Boolean(dailySnapshot), dailySnapshot?.name)
    await backend.mutateLibrary(app, (library) => ({
      ...library,
      tasks: [...library.tasks, task('task_lost', '删库前新增', now)],
    }))
    rmSync(path.join(dataDir, 'todo.db'))
    const recovered = await backend.restoreFromSnapshot(app, dailySnapshot.name)
    check('restore works after todo.db is deleted', recovered.ok === true, recovered.error)

    const restored = await backend.currentLibrary()
    const restoredIds = restored.tasks.map((item) => item.id).sort()
    check('the snapshot rows are back', sameIds(restoredIds, ['task_drill']), restoredIds)
    const finalJson = readExportJson(dataDir)
    check('todo.json is rewritten', sameIds(exportIds(finalJson, 'tasks'), ['task_drill']))
    const finalInfo = await backend.database().info()
    check('todo.db agrees with todo.json', finalInfo.rows.tasks === 1 && finalInfo.rows.memos === 1, finalInfo.rows)
    check(
      'storedSchema() now reads the current version',
      backend.storedSchema(path.join(dataDir, 'todo.db')) === backend.DB_SCHEMA_VERSION,
    )
  } catch (error) {
    failed += 1
    console.error('drill crashed:', error)
  } finally {
    if (failed) console.error(`临时目录留着排查：${work}`)
    else rmSync(work, { recursive: true, force: true })
  }

  console.log(failed ? `DB DRILL FAILED (${failed})` : 'DB DRILL OK')
  return failed ? 1 : 0
}

/* ── 入口 ────────────────────────────────────────────────────────────────── */

const argv = process.argv.slice(2)
const dirIndex = argv.indexOf('--dir')
const dataDir = dirIndex >= 0 ? path.resolve(argv[dirIndex + 1]) : defaultDataDir()
const positional = argv.filter(
  (arg, index) => !arg.startsWith('--') && (dirIndex < 0 || index !== dirIndex + 1),
)
const command = positional[0] || 'list'

let code = 1
if (command === 'list') code = await listCommand(dataDir)
else if (command === 'restore' && positional[1]) code = await restoreCommand(dataDir, positional[1], argv.includes('--apply'))
else if (command === 'drill') code = await drillCommand()
else {
  console.error('用法：node scripts/db-restore.mjs [list | restore <快照名> [--apply] | drill] [--dir <数据目录>]')
}
process.exit(code)
