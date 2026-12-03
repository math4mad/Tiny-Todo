// tinyjs backend — full system access via txiki.js (the 'tjs' global).
// Owns the iCloud Drive file, the menu bar, and the tray.
import { mergeLibraries, normalizeLibrary } from '../src/shared/library'
import type { Library } from '../src/shared/types'
import { createMcpServer, type McpServerHandle } from './mcp'

const FILE_NAME = 'todo.json'
const FOLDER_NAME = 'Todo'

/** Default localhost port for the MCP endpoint. */
const MCP_PORT = 7317

type SyncMode = 'icloud' | 'local'

interface Summary {
  today: number
  overdue: number
  inbox: number
}

type NativeLang = 'en' | 'zh'

const NATIVE = {
  en: {
    file: 'File',
    newTodo: 'New To-do',
    newProject: 'New Project',
    sync: 'Sync Now',
    closeWindow: 'Close Window',
    settings: 'Settings…',
    view: 'View',
    inbox: 'Inbox',
    today: 'Today',
    upcoming: 'Upcoming',
    anytime: 'Anytime',
    someday: 'Someday',
    logbook: 'Logbook',
    kanban: 'Board',
    toggleDetails: 'Toggle Details',
    find: 'Find To-dos…',
    help: 'Help',
    open: 'Open Todo',
    overdue: 'Overdue',
    quit: 'Quit Todo',
    tooltip: (today: number, inbox: number) => `Todo — ${today} today, ${inbox} in Inbox`,
  },
  zh: {
    file: '文件',
    newTodo: '新建待办',
    newProject: '新建项目',
    sync: '立即同步',
    closeWindow: '关闭窗口',
    settings: '设置…',
    view: '视图',
    inbox: '收件箱',
    today: '今天',
    upcoming: '即将到来',
    anytime: '随时',
    someday: '某天',
    logbook: '日志',
    kanban: '看板',
    toggleDetails: '显示详情',
    find: '查找待办…',
    help: '帮助',
    open: '打开 Todo',
    overdue: '已逾期',
    quit: '退出 Todo',
    tooltip: (today: number, inbox: number) => `Todo — 今天 ${today} 条，收件箱 ${inbox} 条`,
  },
} satisfies Record<NativeLang, Record<string, unknown>>

let uiLanguage: NativeLang = 'en'

function detectNativeLang(tag?: string | null): NativeLang {
  return tag?.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let syncDir: string | null = null
let syncFile: string | null = null
let syncMode: SyncMode = 'local'
let lastWritten = ''
let watcher: { close: () => void } | null = null
let remoteTimer: ReturnType<typeof setTimeout> | null = null
let summary: Summary = { today: 0, overdue: 0, inbox: 0 }
let writeQueue: Promise<unknown> = Promise.resolve()

/** Last library the page handed us; newer than disk between debounced saves. */
let lastKnown: Library | null = null
let mcp: McpServerHandle | null = null
let mcpStarting: Promise<McpServerHandle | null> | null = null
let mcpEnabled = true
let mcpToken = ''
let mcpPort = MCP_PORT
let mcpCalls = 0
let mcpLastCallAt: string | null = null
let mcpError: string | null = null

function makeToken(): string {
  const bytes = new Uint8Array(18)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

async function exists(path: string): Promise<boolean> {
  try {
    await tjs.stat(path)
    return true
  } catch {
    return false
  }
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task)
  writeQueue = run.catch(() => undefined)
  return run
}

async function resolveStorage(app: TinyApp): Promise<void> {
  const paths = await app.paths()
  const iCloudDrive = `${paths.home}/Library/Mobile Documents/com~apple~CloudDocs`

  if (await exists(iCloudDrive)) {
    syncMode = 'icloud'
    syncDir = `${iCloudDrive}/${FOLDER_NAME}`
  } else {
    syncMode = 'local'
    syncDir = paths.data
  }

  await tjs.makeDir(syncDir, { recursive: true })
  syncFile = `${syncDir}/${FILE_NAME}`
}

interface DiskRead {
  library: Library | null
  raw: string
  corrupt: boolean
}

async function readDisk(): Promise<DiskRead> {
  if (!syncFile || !(await exists(syncFile))) return { library: null, raw: '', corrupt: false }
  try {
    const raw = decode(await tjs.readFile(syncFile))
    return { library: normalizeLibrary(JSON.parse(raw)), raw, corrupt: false }
  } catch {
    return { library: null, raw: '', corrupt: true }
  }
}

async function writeDisk(library: Library): Promise<void> {
  if (!syncFile) throw new Error('Storage is not ready yet')
  const json = JSON.stringify(library)
  const temp = `${syncFile}.tmp`
  await tjs.writeFile(temp, json)
  await tjs.rename(temp, syncFile)
  lastWritten = json
}

/** Freshest library: page state beats disk, but disk may hold another device's edits. */
async function currentLibrary(): Promise<Library> {
  const disk = await readDisk()
  const base = lastKnown ?? disk.library
  if (base && disk.library) return mergeLibraries(base, disk.library)
  return base ?? disk.library ?? normalizeLibrary(null)
}

/**
 * Mutate the library from the MCP side: merge with disk, write, and push the
 * result to the page so the window reflects the agent's changes immediately.
 */
async function mutateLibrary(
  app: TinyApp,
  mutate: (library: Library) => Library,
): Promise<Library> {
  return enqueue(async () => {
    const before = await currentLibrary()
    const mutated = mutate(structuredCloneLike(before))
    const incoming = normalizeLibrary(mutated)
    incoming.updatedAt = new Date().toISOString()
    const disk = await readDisk()
    const merged = disk.library ? mergeLibraries(disk.library, incoming) : incoming
    await writeDisk(merged)
    lastKnown = merged
    app.push('sync:remote', { library: merged, path: syncFile, mode: syncMode })
    updateTray(app)
    return merged
  })
}

function structuredCloneLike(library: Library): Library {
  return JSON.parse(JSON.stringify(library)) as Library
}

function mcpStatus() {
  const url = mcp ? mcp.url : null
  return {
    enabled: mcpEnabled,
    running: Boolean(mcp),
    port: mcp ? mcp.port : mcpPort,
    url,
    sseUrl: mcp ? mcp.sseUrl : null,
    token: mcpToken,
    calls: mcpCalls,
    lastCallAt: mcpLastCallAt,
    error: mcpError,
    config: url
      ? {
          mcpServers: {
            todo: {
              type: 'http',
              url,
              headers: { Authorization: `Bearer ${mcpToken}` },
            },
          },
        }
      : null,
  }
}

async function startMcp(app: TinyApp): Promise<McpServerHandle | null> {
  if (mcp) return mcp
  if (!mcpEnabled) return null
  if (mcpStarting) return mcpStarting

  mcpStarting = (async () => {
    try {
      const server = createMcpServer({
        token: mcpToken,
        port: mcpPort,
        version: (await app.info()).version,
        store: {
          read: currentLibrary,
          write: (mutate) => mutateLibrary(app, mutate),
        },
        onActivity: ({ tool, at }) => {
          mcpCalls += 1
          mcpLastCallAt = at
          app.push('mcp:activity', { tool, at, calls: mcpCalls })
        },
        onLog: (message) => console.log(`todo mcp: ${message}`),
      }).start()
      mcp = await server
      mcpError = null
      if (mcp.port !== mcpPort) {
        mcpPort = mcp.port
        void app.store.set('mcp.port', mcpPort)
      }
      app.push('mcp:status', mcpStatus())
      console.log(`todo mcp: listening on ${mcp.url}`)
      return mcp
    } catch (error) {
      mcpError = error instanceof Error ? error.message : String(error)
      app.push('mcp:status', mcpStatus())
      console.error('todo mcp: failed to start', error)
      return null
    } finally {
      mcpStarting = null
    }
  })()

  return mcpStarting
}

async function stopMcp(app: TinyApp): Promise<void> {
  const running = mcp
  mcp = null
  if (running) {
    try {
      await running.close()
    } catch {
      // already closed
    }
  }
  app.push('mcp:status', mcpStatus())
}

function beginWatching(app: TinyApp): void {
  if (!syncDir || watcher) return
  try {
    watcher = tjs.watch(syncDir, (filename) => {
      if (!filename.endsWith(FILE_NAME)) return
      if (remoteTimer) clearTimeout(remoteTimer)
      remoteTimer = setTimeout(() => {
        remoteTimer = null
        void readDisk().then((disk) => {
          if (!disk.library) return
          if (disk.raw === lastWritten) return
          lastWritten = disk.raw
          app.push('sync:remote', {
            library: disk.library,
            path: syncFile,
            mode: syncMode,
          })
        })
      }, 200)
    })
  } catch (error) {
    console.error('todo: file watcher failed', error)
  }
}

function trayMenu(): TinyMenuItem[] {
  const l = NATIVE[uiLanguage]
  const items: TinyMenuItem[] = [
    { id: 'show', label: l.open },
    { id: 'new-task', label: l.newTodo },
    { separator: true },
    { id: 'count-today', label: `${l.today} · ${summary.today}`, enabled: false },
    { id: 'count-inbox', label: `${l.inbox} · ${summary.inbox}`, enabled: false },
  ]
  if (summary.overdue > 0) {
    items.push({ id: 'count-overdue', label: `${l.overdue} · ${summary.overdue}`, enabled: false })
  }
  items.push(
    { separator: true },
    { id: 'sync', label: l.sync },
    { separator: true },
    { id: 'quit', label: l.quit },
  )
  return items
}

function updateTray(app: TinyApp): void {
  const os = app.system.os()
  const icon = os === 'macos' ? 'sf:checklist' : os === 'windows' ? 'emoji:☑' : undefined
  try {
    app.tray.set({
      icon,
      title: summary.today > 0 ? String(summary.today) : '',
      titleFont: 'monospacedDigit',
      tooltip: NATIVE[uiLanguage].tooltip(summary.today, summary.inbox),
      primaryAction: true,
      menu: trayMenu(),
    })
    app.badge(summary.today > 0 ? String(summary.today) : '')
  } catch (error) {
    console.error('todo: tray update failed', error)
  }
}

function setupMenu(app: TinyApp): void {
  const isMac = app.system.isMacOS()
  const l = NATIVE[uiLanguage]
  const menus: TinyMenu[] = []

  if (isMac) {
    menus.push({
      role: 'app',
      items: [{ id: 'settings', label: l.settings, key: ',' }],
    })
  }

  menus.push({
    title: l.file,
    items: [
      { id: 'new-task', label: l.newTodo, key: 'n' },
      { id: 'new-project', label: l.newProject, key: 'N' },
      { separator: true },
      { id: 'sync', label: l.sync, key: 'R' },
      ...(isMac ? [] : [{ separator: true }, { id: 'settings', label: l.settings, key: ',' }]),
      { separator: true },
      { id: 'close-window', label: l.closeWindow, key: 'w' },
    ],
  })

  menus.push({
    role: 'edit',
    items: [
      { role: 'standard' },
      { separator: true },
      { id: 'find', label: l.find, key: 'f' },
    ],
  })

  menus.push({
    title: l.view,
    items: [
      { id: 'view:inbox', label: l.inbox, key: '1' },
      { id: 'view:today', label: l.today, key: '2' },
      { id: 'view:upcoming', label: l.upcoming, key: '3' },
      { id: 'view:anytime', label: l.anytime, key: '4' },
      { id: 'view:someday', label: l.someday, key: '5' },
      { id: 'view:logbook', label: l.logbook, key: '6' },
      { id: 'view:kanban', label: l.kanban, key: '7' },
      { separator: true },
      { id: 'toggle-detail', label: l.toggleDetails, key: 'D' },
    ],
  })

  menus.push({
    role: 'help',
    items: [{ id: 'website', label: 'tinyjs.app' }],
  })

  app.menu.set(menus)
}

function activate(app: TinyApp): void {
  app.show()
  app.window('main').show()
}

export const api: Record<string, TinyApiHandler> = {
  load: async () => {
    const disk = await readDisk()
    if (disk.library && disk.raw) lastWritten = disk.raw
    if (disk.library) lastKnown = disk.library
    return {
      library: disk.library,
      path: syncFile,
      mode: syncMode,
      found: disk.library !== null,
    }
  },

  pull: async () => {
    const disk = await readDisk()
    if (disk.library && disk.raw) lastWritten = disk.raw
    if (disk.library) lastKnown = disk.library
    return {
      library: disk.library,
      path: syncFile,
      mode: syncMode,
      found: disk.library !== null,
    }
  },

  save: async ({ library }: { library: Library }) =>
    enqueue(async () => {
      const disk = await readDisk()
      if (disk.corrupt && syncFile) {
        try {
          await tjs.rename(syncFile, `${syncFile}.corrupt-${Date.now()}`)
        } catch {
          // the corrupt file stays; the write below still replaces it
        }
      }
      const incoming = normalizeLibrary(library)
      const merged = disk.library ? mergeLibraries(disk.library, incoming) : incoming
      await writeDisk(merged)
      lastKnown = merged
      return {
        library: merged,
        path: syncFile,
        mode: syncMode,
        savedAt: new Date().toISOString(),
      }
    }),

  setLocale: async ({ language }: { language: string }, app: TinyApp) => {
    const next = language === 'zh' ? 'zh' : 'en'
    if (next !== uiLanguage) {
      uiLanguage = next
      setupMenu(app)
      updateTray(app)
    }
    return uiLanguage
  },

  summary: async ({ today, overdue, inbox }: Summary, app: TinyApp) => {
    summary = {
      today: Number(today) || 0,
      overdue: Number(overdue) || 0,
      inbox: Number(inbox) || 0,
    }
    updateTray(app)
    return true
  },

  reveal: async ({ path }: { path: string }, app: TinyApp) => {
    if (!syncDir || !path || !path.startsWith(syncDir)) return false
    await app.shell.reveal(path)
    return true
  },

  mcpStatus: async () => mcpStatus(),

  mcpSetEnabled: async ({ enabled }: { enabled: boolean }, app: TinyApp) => {
    mcpEnabled = Boolean(enabled)
    await app.store.set('mcp.enabled', mcpEnabled)
    if (mcpEnabled) await startMcp(app)
    else await stopMcp(app)
    return mcpStatus()
  },

  mcpRotateToken: async ({}, app: TinyApp) => {
    mcpToken = makeToken()
    await app.store.set('mcp.token', mcpToken)
    const wasRunning = Boolean(mcp)
    await stopMcp(app)
    if (wasRunning) await startMcp(app)
    return mcpStatus()
  },
}

export async function init(app: TinyApp): Promise<void> {
  try {
    const saved = await app.store.get('language')
    if (saved === 'en' || saved === 'zh') {
      uiLanguage = saved
    } else {
      const locale = await app.system.locale()
      uiLanguage = detectNativeLang(locale?.language)
    }
  } catch {
    uiLanguage = 'en'
  }

  await resolveStorage(app)
  beginWatching(app)

  // MCP: localhost JSON-RPC for agents. The token is generated once and kept
  // in the app store; the endpoint is only reachable from this machine.
  try {
    const savedToken = await app.store.get('mcp.token')
    mcpToken = typeof savedToken === 'string' && savedToken.length >= 16 ? savedToken : makeToken()
    if (savedToken !== mcpToken) await app.store.set('mcp.token', mcpToken)
    const savedPort = Number(await app.store.get('mcp.port'))
    if (savedPort > 0) mcpPort = savedPort
    const savedEnabled = await app.store.get('mcp.enabled')
    mcpEnabled = savedEnabled !== false
  } catch {
    mcpToken = mcpToken || makeToken()
  }
  if (mcpEnabled) void startMcp(app)

  app.setHideOnClose(true)
  setupMenu(app)
  updateTray(app)
}

export function onMenu(id: string, app: TinyApp): void {
  if (id === 'close-window') {
    app.window('main').hide()
    return
  }
  if (id === 'website') {
    void app.shell.open('https://tinyjs.app')
    return
  }
  if (id === 'find') {
    activate(app)
    app.push('menu:action', { id: 'focus-search' })
    return
  }
  activate(app)
  app.push('menu:action', { id })
}

export function onTray(id: string | null, app: TinyApp): void {
  if (id === null || id === 'show' || id === 'count-today' || id === 'count-inbox') {
    activate(app)
    return
  }
  if (id === 'quit') {
    app.quit()
    return
  }
  if (id === 'sync') {
    app.push('menu:action', { id: 'sync' })
    return
  }
  activate(app)
  app.push('menu:action', { id })
}

export function onSystem(kind: 'theme' | 'sleep' | 'wake', _value: string, app: TinyApp): void {
  if (kind === 'wake') updateTray(app)
}

export function onLocale(locale: { language?: string } | null, app: TinyApp): void {
  app.push('locale', { language: detectNativeLang(locale?.language) })
}

/** `tiny-todo://projects/<key>/tasks/<id>` — bring the window up on that item. */
export function onOpenUrl(url: string, app: TinyApp): void {
  activate(app)
  app.push('open:uri', { url })
}
