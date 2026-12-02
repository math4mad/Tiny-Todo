// tinyjs backend — full system access via txiki.js (the 'tjs' global).
// Owns the iCloud Drive file, the menu bar, and the tray.
import { mergeLibraries, normalizeLibrary } from '../src/shared/library'
import type { Library } from '../src/shared/types'

const FILE_NAME = 'todo.json'
const FOLDER_NAME = 'Todo'

type SyncMode = 'icloud' | 'local'

interface Summary {
  today: number
  overdue: number
  inbox: number
}

let syncDir: string | null = null
let syncFile: string | null = null
let syncMode: SyncMode = 'local'
let lastWritten = ''
let watcher: { close: () => void } | null = null
let remoteTimer: ReturnType<typeof setTimeout> | null = null
let summary: Summary = { today: 0, overdue: 0, inbox: 0 }
let writeQueue: Promise<unknown> = Promise.resolve()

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
  const items: TinyMenuItem[] = [
    { id: 'show', label: 'Open Todo' },
    { id: 'new-task', label: 'New To-do' },
    { separator: true },
    { id: 'count-today', label: `Today · ${summary.today}`, enabled: false },
    { id: 'count-inbox', label: `Inbox · ${summary.inbox}`, enabled: false },
  ]
  if (summary.overdue > 0) {
    items.push({ id: 'count-overdue', label: `Overdue · ${summary.overdue}`, enabled: false })
  }
  items.push(
    { separator: true },
    { id: 'sync', label: 'Sync Now' },
    { separator: true },
    { id: 'quit', label: 'Quit Todo' },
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
      tooltip: `Todo — ${summary.today} today, ${summary.inbox} in Inbox`,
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
  const menus: TinyMenu[] = []

  if (isMac) {
    menus.push({
      role: 'app',
      items: [{ id: 'settings', label: 'Settings…', key: ',' }],
    })
  }

  menus.push({
    title: 'File',
    items: [
      { id: 'new-task', label: 'New To-do', key: 'n' },
      { id: 'new-project', label: 'New Project', key: 'N' },
      { separator: true },
      { id: 'sync', label: 'Sync Now', key: 'R' },
      ...(isMac ? [] : [{ separator: true }, { id: 'settings', label: 'Settings…', key: ',' }]),
      { separator: true },
      { id: 'close-window', label: 'Close Window', key: 'w' },
    ],
  })

  menus.push({
    role: 'edit',
    items: [
      { role: 'standard' },
      { separator: true },
      { id: 'find', label: 'Find To-dos…', key: 'f' },
    ],
  })

  menus.push({
    title: 'View',
    items: [
      { id: 'view:inbox', label: 'Inbox', key: '1' },
      { id: 'view:today', label: 'Today', key: '2' },
      { id: 'view:upcoming', label: 'Upcoming', key: '3' },
      { id: 'view:anytime', label: 'Anytime', key: '4' },
      { id: 'view:someday', label: 'Someday', key: '5' },
      { id: 'view:logbook', label: 'Logbook', key: '6' },
      { separator: true },
      { id: 'toggle-detail', label: 'Toggle Details', key: 'D' },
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
      return {
        library: merged,
        path: syncFile,
        mode: syncMode,
        savedAt: new Date().toISOString(),
      }
    }),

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
}

export async function init(app: TinyApp): Promise<void> {
  await resolveStorage(app)
  beginWatching(app)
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
