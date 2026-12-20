#!/usr/bin/env node
// Backend smoke test: bundle `backend/main.ts` with esbuild, run it under Node
// against a stubbed `tjs` global and a fake app, then exercise the tiny API.
//
// This is the guard for `backend/main.ts` being a thin entry point: it proves
// the module graph loads, `init()` builds storage/tray/MCP/peer sync, and the
// handlers still answer with the same shapes.
//
//   npm run smoke:backend
import { build } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import fsp from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const root = mkdtempSync(path.join(tmpdir(), 'todo-backend-smoke-'))
const state = path.join(root, 'state')
const outfile = path.join(root, 'backend.mjs')
const sqliteStub = path.join(root, 'tjs-sqlite-stub.mjs')

for (const dir of ['data', 'home', 'cache']) mkdirSync(path.join(state, dir), { recursive: true })
// P1-8 — run against a real SQLite so snapshots/restores can be exercised:
// the real `tjs:sqlite` API is mapped onto Node's built-in `node:sqlite`.
writeFileSync(
  sqliteStub,
  `import { DatabaseSync } from 'node:sqlite'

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
          // already rolled back
        }
        throw error
      }
    }
  }
  close() {
    this.#db.close()
  }
}
`,
)

await build({
  entryPoints: [path.join(import.meta.dirname, '..', 'backend', 'main.ts')],
  bundle: true,
  platform: 'neutral',
  format: 'esm',
  external: ['tjs:*', 'node:sqlite'],
  alias: { 'tjs:sqlite': sqliteStub },
  outfile,
  logLevel: 'warning',
})

const tjs = {
  env: { HOME: path.join(state, 'home'), PATH: '/usr/bin:/bin' },
  async stat(target) {
    const stat = await fsp.stat(target)
    return { size: stat.size, mtime: stat.mtime.toISOString(), isDirectory: stat.isDirectory() }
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
    throw new Error('no child processes in this harness')
  },
  serve({ port }) {
    return { port: port || 45999, close: async () => {} }
  },
}
globalThis.tjs = tjs

const events = []
const store = new Map()
const app = {
  store: {
    get: async (key) => store.get(key),
    set: async (key, value) => void store.set(key, value),
  },
  paths: async () => ({
    data: path.join(state, 'data'),
    home: path.join(state, 'home'),
    cache: path.join(state, 'cache'),
  }),
  info: async () => ({ version: '0.0.0-smoke' }),
  system: { locale: async () => ({ language: 'en' }), os: () => 'macos', isMacOS: () => true },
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

let failed = 0
const check = (label, ok, extra) => {
  if (!ok) failed += 1
  const suffix = extra === undefined ? '' : ` — ${JSON.stringify(extra)}`
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${suffix}`)
}

const backend = await import(pathToFileURL(outfile).href)

const hooks = ['api', 'init', 'onMenu', 'onTray', 'onBeforeQuit', 'onQuit', 'onSystem', 'onLocale', 'onOpenUrl']
check('main.ts exports the tinyjs hooks', hooks.every((key) => key in backend))

// Keep in sync with the api key diff when handlers are added or removed.
check('api exposes every handler it used to', Object.keys(backend.api).length === 72, Object.keys(backend.api).length)
check('seat:manifest handler exists', typeof backend.api['seat:manifest'] === 'function')
check(
  'worktree handlers exist',
  ['git:worktrees', 'git:worktree:create', 'git:worktree:remove', 'git:worktree:prune'].every(
    (name) => typeof backend.api[name] === 'function',
  ),
)
check('run workspace rollback handler exists', typeof backend.api['seat:workspace:rollback'] === 'function')

await backend.init(app)
check('init() completed', true)

const loaded = await backend.api.load({}, app)
check('load() reports the store path', loaded.path?.endsWith('/todo.json') === true, loaded.path)
check('load() starts from an empty library', Array.isArray(loaded.library?.tasks) && loaded.library.tasks.length === 0)

const now = new Date().toISOString()
const saved = await backend.api.save(
  {
    library: {
      ...loaded.library,
      tasks: [
        {
          id: 'task_smoke',
          title: 'split main.ts',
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
        },
      ],
    },
  },
  app,
)
check('save() round-trips a to-do', saved.library.tasks.length === 1, saved.library.tasks[0]?.title)
check('pull() sees the saved to-do', (await backend.api.pull({}, app)).library.tasks.length === 1)

// Stage 50 — memo bodies live on disk; the page only ever sees summaries.
const memoBody = '# 结论\n先做只读'
const withMemo = {
  ...saved.library,
  memos: [
    {
      id: 'memo_smoke',
      taskId: 'task_smoke',
      title: '调研 memo 存哪',
      body: memoBody,
      bodyLoaded: true,
      excerpt: '',
      pinned: false,
      order: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
  ],
}
const memoEcho = (await backend.api.save({ library: withMemo }, app)).library.memos[0]
check('save() echoes the body it was given', memoEcho.bodyLoaded === true && memoEcho.body === memoBody)
check('save() derives the excerpt', memoEcho.excerpt === '结论 先做只读', memoEcho.excerpt)

const reloaded = await backend.api.load({}, app)
const summary = reloaded.library.memos[0]
check('load() answers with a summary', summary.bodyLoaded === false && summary.body === '', {
  excerpt: summary.excerpt,
})
check('memo:get returns the body', (await backend.api['memo:get']({ id: 'memo_smoke' }, app))?.memo?.body === memoBody)

// The dangerous save: the page only has the summary. It must not blank the disk.
const resummarized = await backend.api.save({ library: { ...reloaded.library } }, app)
check('a summary save stays a summary in the response', resummarized.library.memos[0].body === '')
const onDisk = JSON.parse(readFileSync(loaded.path, 'utf8'))
check('a summary save keeps the body on disk', onDisk.memos[0].body === memoBody)
check('memo:get still finds the body', (await backend.api['memo:get']({ id: 'memo_smoke' }, app))?.memo?.body === memoBody)
check('memo:get ignores an unknown memo', (await backend.api['memo:get']({ id: 'memo_nope' }, app)) === null)

await backend.api.summary({ today: 3, overdue: 1, inbox: 2 }, app)
check('summary() updates the tray', true)
check('setLocale() switches language', (await backend.api.setLocale({ language: 'zh' }, app)) === 'zh')
check('db:info reports the live database', (await backend.api['db:info']({}, app))?.schema === 7)
check('skills:load reports a missing catalog', (await backend.api['skills:load']({}, app)).error !== null)

// P1-8 — 删库后恢复：快照里的行要回到 todo.db，并同步重写 todo.json。
const snapshot = (await backend.api['backup:snapshot']({}, app)).snapshots[0]
check('backup:snapshot writes a snapshot', Boolean(snapshot?.name), snapshot?.name)
const grown = await backend.api.save(
  {
    library: {
      ...reloaded.library,
      tasks: [
        ...reloaded.library.tasks,
        { ...reloaded.library.tasks[0], id: 'task_later', title: 'snapshot 之后新增' },
      ],
    },
  },
  app,
)
check('a row written after the snapshot lands', grown.library.tasks.length === 2)
rmSync(path.join(state, 'data', 'todo.db'))
const restored = await backend.api['backup:restore']({ name: snapshot.name }, app)
check('backup:restore survives a deleted database', restored.ok === true, restored.error)
const afterRestore = await backend.api.pull({}, app)
check(
  'restore puts the snapshot rows back',
  afterRestore.library.tasks.length === 1 && afterRestore.library.memos.length === 1,
  afterRestore.library.tasks.map((item) => item.id),
)
const restoredJson = JSON.parse(readFileSync(loaded.path, 'utf8'))
const restoredInfo = await backend.api['db:info']({}, app)
check(
  'restore keeps todo.json and todo.db in sync',
  restoredInfo.rows.tasks === restoredJson.tasks.length && restoredInfo.rows.memos === restoredJson.memos.length,
  { db: restoredInfo.rows, json: restoredJson.tasks.length },
)
check('project:roots has a default root', (await backend.api['project:roots']({}, app)).roots.length === 1)
check('env:info returns a machine name', typeof (await backend.api['env:info']({}, app)).machine === 'string')
check('sync:info returns peer settings', typeof (await backend.api['sync:info']({}, app)).auto === 'boolean')

// The MCP server starts asynchronously inside init().
await new Promise((resolve) => setTimeout(resolve, 50))
const status = await backend.api.mcpStatus({}, app)
check('mcpStatus() shows a running server', status.running === true, { url: status.url })
const descriptorPath = path.join(state, 'data', 'mcp.json')
check('mcp.json descriptor written', existsSync(descriptorPath))
if (existsSync(descriptorPath)) {
  const descriptor = JSON.parse(readFileSync(descriptorPath, 'utf8'))
  check('descriptor carries the live url', descriptor.url === status.url, descriptor.url)
}
check('blackboard:state returns a snapshot', (await backend.api['blackboard:state']({ cursor: 0 }, app)).snapshot !== null)

await backend.onQuit(app)
rmSync(root, { recursive: true, force: true })
console.log(failed ? `BACKEND SMOKE FAILED (${failed})` : 'BACKEND SMOKE OK')
process.exit(failed ? 1 : 0)
