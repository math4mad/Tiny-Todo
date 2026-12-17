/**
 * Startup orchestration and the native hooks tinyjs calls.
 *
 * `init()` is the one place that decides the order things come up: language and
 * chrome, storage, tailnet sync, skill catalog, scan roots, seats, MCP, then the
 * ChatRoom service. Everything it touches lives in its own module.
 */
import { describeSeats, probeSeats } from './seats'
import { currentLibrary, ensureDailySnapshot, mutateLibrary, openDatabase, resolveStorage } from './storage'
import { initPeerSync } from './peerSync'
import { resolveSkillRoute } from './skillRoute'
import { resolveScanRoots } from './projectRoots'
import { resolveSeatRuntime, resolveSeats } from './seatPrefs'
import { ensureChatRoom, shutdownChatRoom } from './chatroomService'
import { initMcpSettings, mcpEnabledNow, mcpStatus, startMcp } from './mcpService'
import { syncProjectBoards } from './projectBoard'
import { PROTOCOL_VERSIONS } from './mcp'
import { runtimeHealth } from './runtime'
import { logRuntime } from './runtimeLog'
import { activate, detectLanguage, initLanguage, setupMenu, updateTray } from './tray'
import { onAssistantHotkey, refreshAssistantHotkey, shutdownAssistantHotkey } from './hotkey'

export async function init(app: TinyApp): Promise<void> {
  try {
    const saved = await app.store.get('language')
    if (saved === 'en' || saved === 'zh') initLanguage(saved)
    else {
      const locale = await app.system.locale()
      initLanguage(detectLanguage(locale?.language))
    }
  } catch {
    // keep the default (English)
  }

  await resolveStorage(app)
  await openDatabase()
  // Stage 67 — make sure local project folders have a current board snapshot on launch.
  try {
    const paths = await app.paths()
    await syncProjectBoards(await currentLibrary(), paths.home)
  } catch (error) {
    console.error('todo board: startup export failed', error)
  }
  // P0-2 — 每天第一次打开时留一份 todo.db 快照，再按保留天数清理旧快照。
  await ensureDailySnapshot(app)
  logRuntime('boot', 'storage and database ready')

  // P1-1 — both /health endpoints answer from the same snapshot; the peer
  // listener needs it too, so resolve the version once here.
  const version = await app.info().then((info) => info.version).catch(() => 'unknown')
  const health = (role: 'mcp' | 'sync') => () =>
    runtimeHealth({
      version,
      role,
      protocol: role === 'mcp' ? PROTOCOL_VERSIONS[0] : 1,
      mcp: mcpStatus(),
    })

  // Stage 27 — device-to-device sync over the tailnet. Reads/writes go through
  // the same mutateLibrary the MCP server uses, so a merged library lands on
  // the page exactly like an agent edit.
  await initPeerSync(app, {
    read: currentLibrary,
    write: (library) => mutateLibrary(app, () => library, { source: 'peer' }),
    onLog: (message) => console.log(`todo sync: ${message}`),
    health: health('sync'),
  })
  await resolveSkillRoute(app)
  await resolveScanRoots(app)
  await resolveSeats(app)
  await resolveSeatRuntime(app)
  // Stage 31 — say once per launch what the seat chips will show, so a missing
  // CLI or a missing login is visible in the log and not only in the UI.
  void app
    .paths()
    .then((paths) => probeSeats(paths.home))
    .then((seats) => {
      logRuntime('seats', describeSeats(seats))
      console.log(`todo seats: ${describeSeats(seats)}`)
    })
    .catch(() => undefined)

  // MCP: localhost JSON-RPC for agents. The token is generated once and kept
  // in the app store; the endpoint is only reachable from this machine.
  await initMcpSettings(app)
  if (mcpEnabledNow()) void startMcp(app)

  // Stage 23 — ChatRoom 作为本地 A2A 服务：启动探活，必要时拉起，退出回收。
  void ensureChatRoom(app)

  app.setHideOnClose(true)
  setupMenu(app)
  updateTray(app)
  // P2-1 — system-wide assistant hotkey (best-effort; ⌘J remains the fallback).
  const hotkey = await refreshAssistantHotkey(app)
  if (hotkey.registered) console.log(`todo assistant: hotkey ${hotkey.combo}`)
  else if (hotkey.enabled) console.log(`todo assistant: hotkey unavailable (${hotkey.reason})`)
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
  if (id === 'settings') {
    activate(app)
    app.push('menu:action', { id: 'settings' })
    return
  }
  activate(app)
  app.push('menu:action', { id })
}

export function onSystem(kind: 'theme' | 'sleep' | 'wake', _value: string, app: TinyApp): void {
  if (kind === 'wake') updateTray(app)
}

/**
 * Stage 23 — the ChatRoom child dies with the window that started it.
 * `onBeforeQuit` is awaited by tinyjs, but keep the kill synchronous so a
 * plain `onQuit` path has the same effect.
 */
/** P2-1 — system-wide hotkey press routed from the backend runtime. */
export function onHotkey(id: string, app: TinyApp): void {
  onAssistantHotkey(id, app)
}

export function onBeforeQuit(_info: unknown, app: TinyApp): boolean {
  shutdownAssistantHotkey(app)
  shutdownChatRoom()
  return true
}

export function onQuit(app: TinyApp): void {
  shutdownAssistantHotkey(app)
  shutdownChatRoom()
}

export function onLocale(locale: { language?: string } | null, app: TinyApp): void {
  app.push('locale', { language: detectLanguage(locale?.language) })
}

/** `tiny-todo://projects/<key>/tasks/<id>` — bring the window up on that item. */
export function onOpenUrl(url: string, app: TinyApp): void {
  activate(app)
  app.push('open:uri', { url })
}
