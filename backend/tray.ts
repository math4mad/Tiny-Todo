/**
 * Menu bar / tray / dock badge: the native chrome around the window.
 *
 * Holds the UI language and the summary the badge shows, so any module that
 * changes a count can refresh the chrome without knowing how it is drawn.
 */
export type SyncMode = 'local'

export interface Summary {
  today: number
  overdue: number
  inbox: number
}

export type NativeLang = 'en' | 'zh'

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
    skills: 'Skills',
    links: 'Links',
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
    skills: '技能',
    links: '链接',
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
/** What the badge and the tray tooltip show; pushed from the page. */
let summary: Summary = { today: 0, overdue: 0, inbox: 0 }

function detectNativeLang(tag?: string | null): NativeLang {
  return tag?.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

/** Set the language before the chrome exists (no menu/tray rebuild). */
export function initLanguage(next: NativeLang): void {
  uiLanguage = next
}

/** Current UI language, for the menu labels and the tray tooltip. */
export function language(): NativeLang {
  return uiLanguage
}

export function setLanguage(next: NativeLang, app: TinyApp): void {
  if (next === uiLanguage) return
  uiLanguage = next
  setupMenu(app)
  updateTray(app)
}

export function detectLanguage(tag?: string | null): NativeLang {
  return detectNativeLang(tag)
}

export function setSummary(next: Summary): void {
  summary = {
    today: Number(next.today) || 0,
    overdue: Number(next.overdue) || 0,
    inbox: Number(next.inbox) || 0,
  }
}

export function currentSummary(): Summary {
  return summary
}

export function trayMenu(): TinyMenuItem[] {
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
    { id: 'settings', label: l.settings },
    { separator: true },
    { id: 'quit', label: l.quit },
  )
  return items
}

export function updateTray(app: TinyApp): void {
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

export function setupMenu(app: TinyApp): void {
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
      { id: 'view:skills', label: l.skills, key: '8' },
      { id: 'view:links', label: l.links, key: '9' },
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

/** Bring the window up (menu items, tray clicks, `tiny-todo://` links). */
export function activate(app: TinyApp): void {
  app.show()
  app.window('main').show()
}
