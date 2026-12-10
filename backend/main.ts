// tinyjs backend — full system access via txiki.js (the 'tjs' global).
// Owns the iCloud Drive file, the menu bar, and the tray.
import { mergeLibraries, normalizeLibrary } from '../src/shared/library'
import { createId } from '../src/shared/types'
import { normalizeCatalog } from '../src/shared/skills'
import { taskUri } from '../src/shared/uri'
import { buildTraePrompt, resolveTraeCli, runTraeCli } from './trae'
import type { AgentModel, AgentProvider, ChatMessage, Library, RepoRef } from '../src/shared/types'
import { CHATROOM_BOARD_RELATIVE_PATH, importRoomBoard } from './roomImport'
import {
  addRoomAgent,
  removeRoomAgent,
  summonRoom,
} from './rooms'
import {
  createRoomTopicSynced,
  listChatRoomAgents,
  postRoomPostSynced,
  resolveRoomTopicSynced,
  summonChatRoomAgent,
  type ChatRoomService,
} from './chatRoomBridge'
import { createMcpServer, sendChatToAgents, type McpServerHandle } from './mcp'
import { openDb, type TodoDb } from './db'
import { inspectFolder, scanProjectFolders, writeProjectFile } from './projectScan'
import { planScan } from '../src/shared/projectScan'
import { PROJECT_FILE, projectFileFrom } from '../src/shared/projectFile'
import type { ScanResult } from '../src/shared/projectScan'
import { projectDocs, projectImage } from './docs'
import { gitCommitDetail, gitGraph, gitWorktrees, lastCommitTimes } from './git'
import { keyFor, loadEnv, providerStatuses, testModel } from './agents'
import {
  blockedRun,
  runAgent,
  runBlocker,
  startRun,
  type DispatchContext,
  type DispatchAgentInput,
} from './dispatch'
import { Blackboard } from './blackboard'
import { unloadOllamaModel, ResourceManager, type MemoryReading } from './modelResources'
import { createBlackboardHandler } from './blackboardApi'
import { initPeerSync, peerSettings, runPeerSync, setPeerSettings, type PeerSyncMode } from './peerSync'
import { describeSeats, probeSeats } from './seats'
import {
  configureSeatRuntime,
  reapIdleSeats,
  respondPermission,
  savedThreads,
  seatPolicy,
  seatThreads,
  sendOpencode,
  sendPi,
  stopSeat,
} from './seatRuntime'
import { ensureGateExtension } from './piGate'
import { planProjectInit, runProjectInit } from './projectInit'
import {
  isSeatPolicy,
  normalizeProjectPolicies,
  policyFor,
  type ProjectPolicies,
  type SeatId as SeatIdAlias,
  type SeatPolicy,
} from '../src/shared/seats'
import type { SeatRunEvent, SeatThread } from '../src/shared/seatChat'
import { normalizeAttached, type SeatId, type SeatState } from '../src/shared/seats'
import {
  chatRoomRepoPath,
  createChatRoomSupervisor,
  isLoopbackUrl,
  parseChatRoomConfig,
  probeChatRoom,
  resolveLaunchTarget,
  type ChatRoomSupervisor,
} from './chatroom'
import { resolveTarget, type GatewayEnv } from './modelGateway'
import { DEFAULT_BLACKBOARD_CONFIG } from '../src/shared/blackboard'

const FILE_NAME = 'todo.json'
/** Stage 13 — the local source of truth, rebuilt from the export when unusable. */
const DB_NAME = 'todo.db'

/** Default localhost port for the MCP endpoint. */
const MCP_PORT = 7317

type SyncMode = 'local'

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

function detectNativeLang(tag?: string | null): NativeLang {
  return tag?.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let syncDir: string | null = null
let syncFile: string | null = null
let syncMode: SyncMode = 'local'
/** the SQLite file lives beside the export, in the same synced folder */
let dbFile: string | null = null
let db: TodoDb | null = null
let summary: Summary = { today: 0, overdue: 0, inbox: 0 }
let writeQueue: Promise<unknown> = Promise.resolve()

/** Last library the page handed us; newer than disk between debounced saves. */
let lastKnown: Library | null = null
let mcp: McpServerHandle | null = null
let mcpStarting: Promise<McpServerHandle | null> | null = null
let mcpEnabled = true
let mcpToken = ''
/** 页面 /api 与 A2A 共用；只写进 mcp.json，不交给浏览器。 */
let apiToken = ''
let mcpPort = MCP_PORT
let mcpCalls = 0
let mcpLastCallAt: string | null = null
let mcpError: string | null = null

/** Stage 18 — 黑板与本地模型资源管控的进程级单例（MCP 与 UI 共用）。 */
type BlackboardHandler = (tool: string, args: Record<string, unknown>) => Promise<unknown>
let blackboardInstance: Blackboard | null = null
let resourcesInstance: ResourceManager | null = null
let blackboardCall: BlackboardHandler | null = null
let blackboardStarting: Promise<BlackboardHandler> | null = null
/** 惰性创建：MCP 和设置面板谁先访问都能拿到同一个实例。 */
async function ensureBlackboard(app: TinyApp): Promise<BlackboardHandler> {
  if (blackboardCall) return blackboardCall
  if (blackboardStarting) return blackboardStarting
  blackboardStarting = (async () => {
    const paths = await app.paths()
    const { values } = await loadEnv(paths.data, paths.home)
    const envRecord = values as unknown as Record<string, string>
    const env = values as unknown as GatewayEnv
    const MB = 1024 * 1024
    const memoryLimitBytes =
      (Number(envRecord.BLACKBOARD_MEMORY_LIMIT_MB) || 6144) * MB
    const concurrency = Math.max(1, Number(envRecord.BLACKBOARD_CONCURRENCY) || 4)
    const config = { ...DEFAULT_BLACKBOARD_CONFIG, memoryLimitBytes, concurrency }

    // 真实内存采样：Ollama 的 /api/ps 给出已加载模型的 size_vram，是本地模型
    // 占用最贴近实际的指标；运行时若提供 process.rss 也一并使用。
    const memoryCache: MemoryReading = {
      rssBytes: 0,
      systemTotalBytes: 0,
      systemFreeBytes: 0,
      at: new Date().toISOString(),
    }
    const refreshMemory = async () => {
      let loadedBytes = 0
      try {
        const base = resolveTarget('ollama', env).baseURL.replace(/\/v1\/?$/, '')
        const response = await fetch(`${base}/api/ps`, { signal: AbortSignal.timeout(2000) })
        if (response.ok) {
          const data = (await response.json()) as { models?: { size_vram?: number; size?: number }[] }
          for (const model of data.models ?? []) {
            loadedBytes += Number(model.size_vram ?? model.size ?? 0)
          }
        }
      } catch {
        // Ollama 未启动时忽略
      }
      const proc = (globalThis as { process?: { memoryUsage?: () => { rss: number }; totalmem?: () => number; freemem?: () => number } }).process
      let rssBytes = 0
      let systemTotalBytes = 0
      let systemFreeBytes = 0
      try {
        rssBytes = Number(proc?.memoryUsage?.().rss ?? 0)
        systemTotalBytes = Number(proc?.totalmem?.() ?? 0)
        systemFreeBytes = Number(proc?.freemem?.() ?? 0)
      } catch {
        // 运行时无内存接口
      }
      // 没有进程 RSS 时用已加载模型显存作为占用代理
      memoryCache.rssBytes = rssBytes || loadedBytes
      memoryCache.systemTotalBytes = systemTotalBytes
      memoryCache.systemFreeBytes = systemFreeBytes
      memoryCache.at = new Date().toISOString()
    }
    void refreshMemory()
    const memoryTimer = setInterval(() => void refreshMemory(), 5000)
    ;(memoryTimer as { unref?: () => void }).unref?.()
    const board = new Blackboard({ id: 'main', config })
    board.open()
    const resources = new ResourceManager({
      readMemory: () => memoryCache,
      limits: {
        memoryLimitBytes: config.memoryLimitBytes,
        concurrency: config.concurrency,
        warningRatio: config.warningRatio,
        criticalRatio: config.criticalRatio,
      },
      unloadModel: async (model: string) => {
        await unloadOllamaModel(resolveTarget('ollama', env).baseURL, model)
      },
    })
    blackboardInstance = board
    resourcesInstance = resources
    blackboardCall = createBlackboardHandler({
      blackboard: board,
      resources,
      env,
    })
    return blackboardCall
  })()
  return blackboardStarting
}

/** Where SKILL-ROUTE lives; overridable through the app store. */
const SKILL_ROUTE_DIR_KEY = 'skills.root'
let skillRouteDir = ''
/** Stage 26 — folders scanned for `.ProjectTask/project.json`. Per machine. */
const SCAN_ROOTS_KEY = 'project.scanRoots'
let scanRoots: string[] = []
/** Stage 31 — CLI agent seats: which project uses which, and the model per seat. */
const SEAT_KEY = 'agents.seats'
/** Stage 31 (S2) — seat sessions: threadKey → CLI session id/file (per machine). */
const SEAT_THREADS_KEY = 'agents.threads'
/** Stage 39 — autopilot bindings: projectId → { seat, prompt } (per machine). */
const AUTOPILOT_KEY = 'agents.autopilot'
let seatAttached: Record<string, SeatId[]> = {}
let seatModels: Partial<Record<SeatId, string>> = {}
/** S3 — how much each seat may do unaided: read / confirm / trust. */
let seatPolicies: Partial<Record<SeatId, SeatPolicy>> = {}
/** S35 — per-project overrides of the policy above */
let seatProjectPolicies: ProjectPolicies = {}
/** Last catalog read off disk, handed to the MCP server too. */
let skillCatalog: ReturnType<typeof normalizeCatalog> | null = null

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
async function readExport(): Promise<DiskRead> {
  if (!syncFile || !(await exists(syncFile))) return { library: null, raw: '', corrupt: false }
  try {
    const raw = decode(await tjs.readFile(syncFile))
    return { library: normalizeLibrary(JSON.parse(raw)), raw, corrupt: false }
  } catch {
    return { library: null, raw: '', corrupt: true }
  }
}

async function writeExport(library: Library): Promise<void> {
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
async function openDatabase(): Promise<void> {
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
async function currentLibrary(): Promise<Library> {
  const disk = await readExport()
  const stored = db ? db.readLibrary() : null
  const base = lastKnown ?? stored
  if (base && disk.library) return mergeLibraries(base, disk.library)
  return base ?? disk.library ?? normalizeLibrary(null)
}

/** Persist to SQLite (one transaction) and then to the export others pull. */
async function writeToStore(library: Library): Promise<void> {
  try {
    db?.writeLibrary(library)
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
  await writeExport(library)
  lastKnown = library
}

/** Write, then tell the page (used when the *agent* changed something). */
async function persist(app: TinyApp, library: Library): Promise<void> {
  await writeToStore(library)
  app.push('sync:remote', { library, path: syncFile, mode: syncMode, db: db?.path ?? null })
}

/**
 * Mutate the library from the MCP side: merge, write database + export, and
 * push the result to the page so the window reflects the agent's changes.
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
function roomStore(app: TinyApp) {
  return {
    read: currentLibrary,
    write: (mutate: (library: Library) => Library) => mutateLibrary(app, mutate),
  }
}

/* ── Stage 23 — ChatRoom-4-Agent lifecycle ──────────────────────────────── */

let chatRoom: ChatRoomSupervisor | null = null

/** Copy a child's output into the supervisor's bounded log tail. */
function pipeTail(
  stream: { getReader(): ReadableStreamDefaultReader<Uint8Array> } | null,
  sink: (chunk: string) => void,
): void {
  if (!stream) return
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) sink(decoder.decode(value))
      }
    } catch {
      // the child closed its pipe
    }
  })()
}

/**
 * Stage 23 — probe the A2A service and, when it is down, start the ChatRoom app
 * resolved from the library's `chatroom-4-agent` project. The child is killed
 * on quit; a service started by hand is reported as external and left alone.
 */
async function ensureChatRoom(app: TinyApp): Promise<void> {
  const paths = await app.paths()
  const saved = await app.store.get('chatroom.config')
  const config = parseChatRoomConfig(saved)
  const supervisor = createChatRoomSupervisor({
    config,
    probe: (url) => probeChatRoom(url),
    launch: async () => {
      const env = await loadEnv(paths.data, paths.home).catch(() => ({
        values: {} as Record<string, string>,
        sources: [],
      }))
      const library = await currentLibrary()
      return resolveLaunchTarget({
        command: config.command,
        env: env.values,
        home: paths.home,
        repoPath: chatRoomRepoPath(library),
        exists,
      })
    },
    spawn: (target) => {
      const proc = tjs.spawn(target.argv, {
        cwd: target.cwd,
        env: target.env
          ? { ...(tjs.env as unknown as Record<string, string>), ...target.env }
          : undefined,
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      })
      pipeTail(proc.stdout, (chunk) => supervisor.appendLog(chunk))
      pipeTail(proc.stderr, (chunk) => supervisor.appendLog(chunk))
      return proc
    },
    persist: async (next) => {
      await app.store.set('chatroom.config', next)
    },
  })
  chatRoom = supervisor
  await supervisor.boot()
}

/** The board bridge only talks to a service that is actually answering. */
function chatRoomService(): ChatRoomService | null {
  const status = chatRoom?.status()
  return status && status.state === 'running' ? { url: status.url } : null
}

/**
 * Stage 20 — 读取本机 ChatRoom-4-Agent 的 board.json 并幂等镜像进库。
 * 只读来源项目；重复导入不会产生重复的 topic/post。
 */
async function importRoomBoardFromDisk(app: TinyApp) {
  const paths = await app.paths()
  const path = `${paths.home}/${CHATROOM_BOARD_RELATIVE_PATH}`
  if (!(await exists(path))) {
    throw new Error(`未找到 ChatRoom 黑板文件 / ChatRoom board not found: ${path}`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(decode(await tjs.readFile(path)))
  } catch (error) {
    throw new Error(
      `无法解析 ChatRoom 黑板文件 / Could not read board.json: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  return importRoomBoard(
    { read: currentLibrary, write: (mutate) => mutateLibrary(app, mutate) },
    raw,
  ).then((result) => ({ ...result, path }))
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

/**
 * Stage 11 — run one or more agents on a prompt.
 *
 * Rows are written twice: `running` before the calls start (so the UI can show
 * "3 workers in flight") and finalised after. A blocked agent never opens a
 * socket, but it still gets a run row with the reason, which is what makes a
 * misconfiguration visible instead of silent.
 */
async function dispatchAgents(
  app: TinyApp,
  params: {
    agentIds?: string[]
    role?: string
    taskType?: string
    prompt?: string
    taskId?: string | null
    projectId?: string | null
  },
) {
  const prompt = String(params.prompt ?? '').trim()
  if (!prompt) throw new Error('prompt is required')

  const paths = await app.paths()
  const library = await currentLibrary()
  const { values } = await loadEnv(paths.data, paths.home)
  const models = new Map(library.agentModels.filter((m) => !m.deletedAt).map((m) => [m.id, m]))
  const providers = new Map(library.agentProviders.filter((p) => !p.deletedAt).map((p) => [p.id, p]))

  const wanted = new Set(params.agentIds ?? [])
  const candidates = library.agents.filter((agent) => {
    if (agent.deletedAt) return false
    if (wanted.size > 0) return wanted.has(agent.id)
    if (params.role && agent.role !== params.role) return false
    if (params.taskType && agent.taskType !== params.taskType) return false
    return true
  })
  if (candidates.length === 0) throw new Error('No agent matches that selector')

  const context: DispatchContext = {
    prompt,
    taskId: params.taskId ?? null,
    projectId: params.projectId ?? null,
  }

  const options = {
    keyFor: (provider: { apiKeyEnv: string }) => keyFor(provider as never, values).key,
    now: () => new Date().toISOString(),
    idFor: () => createId('run'),
  }

  const inputs: DispatchAgentInput[] = []
  const skipped: { agentId: string; errorCode: string }[] = []
  const blocked = []
  for (const agent of candidates) {
    const model = agent.modelId ? (models.get(agent.modelId) ?? null) : null
    const provider = model ? (providers.get(model.providerId) ?? null) : null
    const blocker = runBlocker(agent, model, provider, library.billingPolicy ?? 'any')
    if (blocker) {
      skipped.push({ agentId: agent.id, errorCode: blocker })
      // recorded, but nothing was sent — that is the point of checking first
      blocked.push(blockedRun(agent, model, context, blocker, options))
      continue
    }
    inputs.push({ agent, model: model as NonNullable<typeof model>, provider: provider as NonNullable<typeof provider> })
  }

  const started = inputs.map((input) => startRun(input, context, options))
  const rows = [...started, ...blocked]
  await mutateLibrary(app, (library) => ({ ...library, agentRuns: [...rows, ...library.agentRuns] }))

  const finished = await Promise.all(
    inputs.map((input, index) => runAgent(library, input, started[index], context, options)),
  )

  const byId = new Map(finished.map((run) => [run.id, run]))
  await mutateLibrary(app, (library) => ({
    ...library,
    agentRuns: library.agentRuns.map((run) => byId.get(run.id) ?? run),
  }))

  return { runs: [...finished, ...blocked], skipped }
}

/**
 * Stage 10 — hand other agents the connection details.
 *
 * Agents and MCP clients cannot read the app's store, so the live URL + token
 * are mirrored to a file next to the app data whenever the server starts or its
 * token is rotated. That is the file to point a new client at instead of
 * copy-pasting a token that may have changed since.
 */
async function writeMcpDescriptor(app: TinyApp): Promise<string | null> {
  if (!mcp) return null
  try {
    const paths = await app.paths()
    const file = `${paths.data}/mcp.json`
    const body = {
      name: 'todo',
      transport: 'http',
      url: mcp.url,
      sseUrl: mcp.sseUrl,
      authorization: `Bearer ${mcpToken}`,
      token: mcpToken,
      // 页面 /api 与将来的 A2A 端口共用；Vite 代理会自动注入。
      apiToken,
      apiAuth: { header: 'x-todo-api-token', authorization: `Bearer ${apiToken}` },
      health: `${mcp.url.replace(/\/mcp$/, '')}/health`,
      updatedAt: new Date().toISOString(),
      config: mcpStatus().config,
    }
    await tjs.writeFile(file, JSON.stringify(body, null, 2))
    return file
  } catch {
    return null
  }
}

async function startMcp(app: TinyApp): Promise<McpServerHandle | null> {
  if (mcp) return mcp
  if (!mcpEnabled) return null
  if (mcpStarting) return mcpStarting

  mcpStarting = (async () => {
    try {
      const blackboardHandler = await ensureBlackboard(app)
      const server = createMcpServer({
        // Stage 31 (S2) — an agent (or a script) can hand work to a CLI seat.
        seatSend: (input) =>
          new Promise((resolve) => {
            const runId = `seat_mcp_${Date.now().toString(36)}`
            let collected = ''
            let settled = false
            const finish = (value: {
              ok: boolean
              text?: string
              sessionId?: string | null
              error?: string
            }) => {
              if (settled) return
              settled = true
              resolve(value)
            }
            const timer = setTimeout(() => finish({ ok: false, error: 'seat timeout' }), 180_000)
            const emit = (event: SeatRunEvent) => {
              if (event.runId !== runId) return
              if (event.kind === 'delta') collected += event.text
              // A gate request cannot be answered by a script on the user's
              // behalf: deny it, and let pi explain that it was blocked. A
              // caller that really means it passes `approve`.
              if (event.kind === 'permission') {
                // trust mode answers for the human; otherwise the default is no
                respondPermission(
                  input.threadKey,
                  event.requestId,
                  input.approve === true || seatPolicy(input.seat) === 'trust',
                )
                return
              }
              if (event.kind === 'error') {
                clearTimeout(timer)
                finish({ ok: false, error: event.message })
              }
              if (event.kind === 'done') {
                clearTimeout(timer)
                void saveSeatThreads(app)
                finish({ ok: true, text: event.text || collected, sessionId: event.sessionId })
              }
            }
            try {
              if (input.seat === 'pi') sendPi({ ...input, runId, emit })
              else sendOpencode({ ...input, runId, emit })
            } catch (error) {
              clearTimeout(timer)
              finish({ ok: false, error: error instanceof Error ? error.message : String(error) })
            }
          }),
        token: mcpToken,
        apiToken,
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
        tokenHint: `${(await app.paths()).data}/mcp.json`,
        catalog: async () => (await readSkillCatalog()).catalog,
        // Stage 26：项目文件夹自带的 .ProjectTask/project.json。
        projectScan: async (roots) => {
          const paths = await app.paths()
          return scanProjectFolders(roots && roots.length ? roots : scanRoots, paths.home)
        },
        scanRoots: () => scanRoots,
        writeProjectFile: async (dir, file) => writeProjectFile(dir, file),
        projectFileFor: (project) => projectFileFrom(project),
        // Stage 20：网页端/本机触发同一段 ChatRoom 黑板导入。
        importRooms: () => importRoomBoardFromDisk(app),
        // Stage 25：写黑板时同步到运行中的 ChatRoom（读也走同一个 /board）。
        roomService: chatRoomService,
        // Stage 23：ChatRoom A2A 服务由 MCP 也能查看/拉起/停止。
        chatroom: {
          status: () => chatRoom?.status() ?? null,
          refresh: async () => chatRoom?.refresh() ?? null,
          start: async () => chatRoom?.start() ?? null,
          stop: async () => chatRoom?.stop() ?? null,
          configure: async (patch) => chatRoom?.configure(patch) ?? null,
        },
        // Stage 24：网页端经 /api 读项目文档、Git 图与快照（取代 pages 快照包）。
        project: {
          docs: async (repo) => {
            const paths = await app.paths()
            return projectDocs(repo, paths.home)
          },
          graph: async (repo) => {
            const paths = await app.paths()
            return gitGraph(repo, paths.cache, paths.home)
          },
          image: async (repo, rel) => {
            const paths = await app.paths()
            return projectImage(repo, rel, paths.home)
          },
        },
        // Stage 10: the agent panel and `provider_status` ask this, never for keys.
        dispatch: (params) => dispatchAgents(app, params),
        // Stage 18：黑板与模型工具（MCP）。
        blackboard: (tool, args) => blackboardHandler(tool, args as Record<string, unknown>),
        testAgent: async (id: string) => {
          const library = await currentLibrary()
          const paths = await app.paths()
          const agent = library.agents.find((item) => item.id === id && !item.deletedAt)
          if (!agent) throw new Error(`No agent with id ${id}`)
          const model = library.agentModels.find((item) => item.id === agent.modelId && !item.deletedAt)
          if (!model) throw new Error(`Agent ${id} has no model bound`)
          const provider = library.agentProviders.find(
            (item) => item.id === model.providerId && !item.deletedAt,
          )
          if (!provider) throw new Error(`Model ${model.id} has no provider`)
          return testModel(provider, model, paths.data, paths.home)
        },
        providerKeys: async () => {
          const paths = await app.paths()
          const library = await currentLibrary()
          const statuses = await providerStatuses(library.agentProviders, paths.data, paths.home)
          return statuses.map(({ id, apiKeyEnv, present, matchedEnv }) => ({ id, apiKeyEnv, present, matchedEnv }))
        },
      }).start()
      mcp = await server
      mcpError = null
      if (mcp.port !== mcpPort) {
        mcpPort = mcp.port
        void app.store.set('mcp.port', mcpPort)
      }
      const descriptor = await writeMcpDescriptor(app)
      // Keep the library's builtin MCP row pointing at the live URL: the port
      // moves, and a stale endpoint in the copied agent config is a silent trap.
      void mutateLibrary(app, (library) => ({
        ...library,
        mcpServers: library.mcpServers.map((server) =>
          server.builtin && !server.deletedAt
            ? { ...server, endpoint: mcp!.url, updatedAt: new Date().toISOString() }
            : server,
        ),
      }))
      app.push('mcp:status', mcpStatus())
      console.log(`todo mcp: listening on ${mcp.url}`)
      if (descriptor) console.log(`todo mcp: connection details in ${descriptor}`)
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

/**
 * Stage 12 — the name of this machine, so a to-do can record where the work ran.
 * Asked of `hostname` once and cached; the environment covers a PATH without it,
 * and `''` is a fine answer because the field is free text.
 */
let machineName: string | null = null

async function readMachineName(): Promise<string> {
  if (machineName !== null) return machineName
  machineName = ''
  try {
    const proc = tjs.spawn(['hostname'], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
    const [out, status] = await Promise.all([
      proc.stdout ? proc.stdout.text() : Promise.resolve(''),
      proc.wait(),
    ])
    const name = String(out).trim()
    if (status.exit_status === 0 && name) machineName = name
  } catch {
    // no hostname in PATH — fall back to the environment
  }
  if (!machineName) {
    const env = tjs.env as unknown as Record<string, string>
    machineName = String(env.HOSTNAME ?? env.COMPUTERNAME ?? '').trim()
  }
  return machineName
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
    { id: 'settings', label: l.settings },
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

function activate(app: TinyApp): void {
  app.show()
  app.window('main').show()
}

async function resolveSkillRoute(app: TinyApp): Promise<void> {
  let configured = ''
  try {
    const saved = await app.store.get(SKILL_ROUTE_DIR_KEY)
    if (typeof saved === 'string') configured = saved
  } catch {
    // first run
  }
  if (!configured) {
    const paths = await app.paths()
    configured = `${paths.home}/Programming/SKILL-ROUTE`
  }
  skillRouteDir = configured
}

/**
 * Stage 26 — the roots scanned for `.ProjectTask/project.json`.
 *
 * Kept in the app store, not in the library: an absolute path belongs to the
 * machine it was typed on, and syncing `~/Programming` from a Mac to a Windows
 * box would only produce a dead root.
 */
async function resolveScanRoots(app: TinyApp): Promise<void> {
  let saved: unknown = null
  try {
    saved = await app.store.get(SCAN_ROOTS_KEY)
  } catch {
    // first run
  }
  if (Array.isArray(saved)) {
    scanRoots = saved.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  }
  if (!scanRoots.length) {
    const paths = await app.paths()
    scanRoots = [`${paths.home}/Programming`]
  }
}

/** Stage 31 — read the seat preferences (per machine; never in the library). */
async function resolveSeats(app: TinyApp): Promise<void> {
  try {
    const saved = (await app.store.get(SEAT_KEY)) as {
      attached?: unknown
      models?: unknown
      policies?: unknown
    } | null
    seatAttached = normalizeAttached(saved?.attached)
    const models = saved?.models
    seatModels = {}
    if (models && typeof models === 'object') {
      for (const [id, value] of Object.entries(models as Record<string, unknown>)) {
        if ((id === 'pi' || id === 'opencode') && typeof value === 'string' && value.trim()) {
          seatModels[id] = value.trim()
        }
      }
    }
    seatProjectPolicies = normalizeProjectPolicies(
      (saved as { projectPolicies?: unknown } | null)?.projectPolicies,
    )
    const policies = saved?.policies
    seatPolicies = {}
    if (policies && typeof policies === 'object') {
      for (const [id, value] of Object.entries(policies as Record<string, unknown>)) {
        if ((id === 'pi' || id === 'opencode') && isSeatPolicy(value)) seatPolicies[id] = value
      }
    }
  } catch {
    seatAttached = {}
    seatModels = {}
  }
}

/** Load the seat sessions and hand everything the runtime needs to the module. */
async function resolveSeatRuntime(app: TinyApp): Promise<void> {
  const paths = await app.paths()
  let saved: Record<string, SeatThread> = {}
  try {
    const raw = (await app.store.get(SEAT_THREADS_KEY)) as unknown
    if (raw && typeof raw === 'object') {
      for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        const thread = value as Partial<SeatThread>
        if (!thread || (thread.backend !== 'pi' && thread.backend !== 'opencode')) continue
        if (typeof thread.cwd !== 'string' || !thread.cwd) continue
        saved[key] = {
          backend: thread.backend,
          cwd: thread.cwd,
          sessionId: typeof thread.sessionId === 'string' ? thread.sessionId : null,
          sessionPath: typeof thread.sessionPath === 'string' ? thread.sessionPath : null,
          lastAt: typeof thread.lastAt === 'string' ? thread.lastAt : new Date().toISOString(),
        }
      }
    }
  } catch {
    saved = {}
  }
  const probes = await probeSeats(paths.home).catch(() => [])
  const gate = await ensureGateExtension(paths.data)
  // Stage 34 — a seat process is an expensive child: close it after 15 idle
  // minutes. The CLI session stays on disk, so the next prompt resumes it.
  const reap = setInterval(() => {
    const closed = reapIdleSeats(15 * 60_000)
    if (closed > 0) console.log(`todo seat: reaped ${closed} idle session(s)`)
  }, 60_000)
  ;(reap as { unref?: () => void }).unref?.()
  configureSeatRuntime({
    sessionsDir: `${paths.data}/pi-sessions`,
    saved,
    policyFor: (seat) => seatPolicies[seat] ?? 'confirm',
    gatePath: gate?.path ?? null,
    bins: Object.fromEntries(
      probes.filter((seat) => seat.installed && seat.binary).map((seat) => [seat.id, seat.binary as string]),
    ),
    modelFor: (seat) => seatModels[seat],
    log: (message) => console.log(`todo seat: ${message}`),
  })
}

async function saveSeatThreads(app: TinyApp): Promise<void> {
  try {
    await app.store.set(SEAT_THREADS_KEY, savedThreads())
  } catch {
    // best effort: the session itself is already on disk
  }
}

async function saveSeats(app: TinyApp): Promise<void> {
  try {
    await app.store.set(SEAT_KEY, {
      attached: seatAttached,
      models: seatModels,
      policies: seatPolicies,
      projectPolicies: seatProjectPolicies,
    })
  } catch {
    // the in-memory values stay authoritative for this run
  }
}

async function saveScanRoots(app: TinyApp, roots: string[]): Promise<string[]> {
  const clean = [
    ...new Set(
      roots
        .map((root) => String(root ?? '').trim().replace(/\/+$/, ''))
        .filter((root) => root.length > 0),
    ),
  ]
  scanRoots = clean
  try {
    await app.store.set(SCAN_ROOTS_KEY, clean)
  } catch {
    // a failing store must not lose the in-memory roots
  }
  return scanRoots
}

/**
 * Read SKILL-ROUTE's scan output. Returns null when the directory (or its
 * `data/skills.json`) is missing so the page can fall back to its snapshot.
 */
async function readSkillCatalog() {
  const file = `${skillRouteDir}/data/skills.json`
  try {
    const raw = JSON.parse(decode(await tjs.readFile(file)))
    const catalog = normalizeCatalog(raw, 'skill-route')
    skillCatalog = catalog
    return { catalog, path: file, root: skillRouteDir, error: null as string | null }
  } catch (error) {
    return {
      catalog: skillCatalog,
      path: file,
      root: skillRouteDir,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

const DOC_LIMIT = 400_000

/** Read one SKILL.md for the preview pane (bounded — skills can be huge). */
async function readSkillDoc(path: string, home: string) {
  const allowed = [skillRouteDir, home].filter(Boolean)
  if (!path.endsWith('.md')) return { ok: false, path, body: '', truncated: false, error: 'Not a markdown file' }
  if (!allowed.some((root) => root && path.startsWith(root))) {
    return { ok: false, path, body: '', truncated: false, error: 'Outside the scanned roots' }
  }
  try {
    const bytes = await tjs.readFile(path)
    const truncated = bytes.byteLength > DOC_LIMIT
    const raw = decode(truncated ? bytes.slice(0, DOC_LIMIT) : bytes)
    // SKILL.md files start with YAML frontmatter; show the prose, not the metadata.
    const body = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.test(raw) ? raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '') : raw
    return { ok: true, path, body, truncated }
  } catch (error) {
    return {
      ok: false,
      path,
      body: '',
      truncated: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/** To-dos currently running through `traecli`, so a card cannot start twice. */
const traeRuns = new Set<string>()

export const api: Record<string, TinyApiHandler> = {
  load: async () => {
    const disk = await readExport()
    const library = await currentLibrary()
    lastKnown = library
    return {
      library,
      path: syncFile,
      db: db?.path ?? null,
      mode: syncMode,
      found: Boolean(disk.library || library),
    }
  },

  pull: async () => {
    const disk = await readExport()
    const library = await currentLibrary()
    if (disk.library) db?.writeLibrary(library)
    lastKnown = library
    return {
      library,
      path: syncFile,
      db: db?.path ?? null,
      mode: syncMode,
      found: Boolean(disk.library || library),
    }
  },

  save: async ({ library }: { library: Library }) =>
    enqueue(async () => {
      const disk = await readExport()
      if (disk.corrupt && syncFile) {
        try {
          await tjs.rename(syncFile, `${syncFile}.corrupt-${Date.now()}`)
        } catch {
          // the corrupt file stays; the write below still replaces it
        }
      }
      const incoming = normalizeLibrary(library)
      const merged = disk.library ? mergeLibraries(disk.library, incoming) : incoming
      await writeToStore(merged)
      return {
        library: merged,
        path: syncFile,
        db: db?.path ?? null,
        mode: syncMode,
        savedAt: new Date().toISOString(),
      }
    }),

  /** Stage 13 — what the database holds, for the settings panel and for tests. */
  'db:info': async () => (db ? await db.info() : null),

  /** Stage 2/3 — a to-do chat message that should be answered by agents. */
  'chat:send': async (
    {
      taskId,
      projectId,
      text,
      agentIds,
    }: { taskId?: string; projectId?: string; text?: string; agentIds?: string[] },
    app: TinyApp,
  ) =>
    sendChatToAgents({
      store: { read: currentLibrary, write: (mutate) => mutateLibrary(app, mutate) },
      dispatch: (params) => dispatchAgents(app, params),
      taskId,
      projectId,
      text: String(text ?? ''),
      agentIds,
    }),

  /**
   * Stage 26 — hand a board card to TRAECLI ("@Trae").
   *
   * Returns as soon as the run starts: the CLI can take minutes, and both chat
   * messages it produces (the request and the reply) are pushed to the page by
   * `mutateLibrary` when they land.
   */
  'trae:exec': async ({ taskId }: { taskId?: string }, app: TinyApp) => {
    const id = String(taskId ?? '')
    if (!id) return { ok: false, error: 'taskId is required' }
    if (traeRuns.has(id)) return { ok: false, error: 'ALREADY_RUNNING' }

    const library = await currentLibrary()
    const task = library.tasks.find((item) => item.id === id && !item.deletedAt)
    if (!task) return { ok: false, error: 'TASK_NOT_FOUND' }
    const project =
      (task.projectId
        ? library.projects.find((item) => item.id === task.projectId && !item.deletedAt)
        : null) ?? null
    const repo = project?.repo
    if (!repo || repo.kind !== 'local') return { ok: false, error: 'NO_LOCAL_REPO' }

    const paths = await app.paths()
    const prompt = buildTraePrompt({
      task,
      project,
      uri: taskUri(project, task.id),
      cwd: repo.target,
    })

    // Two messages land immediately: the request and a "running" placeholder.
    // The placeholder is replaced in place when the CLI finishes, so a run that
    // takes minutes is visible from the first second.
    const at = new Date().toISOString()
    const placeholderId = createId('chat')
    await mutateLibrary(app, (current) => ({
      ...current,
      chatMessages: [
        ...current.chatMessages,
        {
          id: createId('chat'),
          taskId: task.id,
          projectId: project?.id ?? null,
          sender: 'user',
          content: `@Trae 执行：${task.title}`,
          agentId: null,
          agentName: '',
          action: null,
          meta: null,
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        } satisfies ChatMessage,
        {
          id: placeholderId,
          taskId: task.id,
          projectId: project?.id ?? null,
          sender: 'agent',
          content: 'Trae 正在执行…（完成后会在这里更新）',
          agentId: 'trae-cli',
          agentName: 'Trae CLI',
          action: null,
          meta: null,
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        } satisfies ChatMessage,
      ],
    }))

    traeRuns.add(id)
    void (async () => {
      let content = ''
      let meta: ChatMessage['meta'] = null
      try {
        const result = await runTraeCli({
          prompt,
          cwd: repo.target,
          bin: resolveTraeCli(tjs.env, paths.home),
          home: paths.home,
          env: tjs.env,
        })
        const summary = result.summary
        content =
          summary.messages.join('\n\n').trim() ||
          summary.errors.join('\n').trim() ||
          (result.ok
            ? '（Trae 没有返回文字）'
            : `Trae 退出码 ${result.exitCode}：${result.stderr.trim().slice(0, 2000)}`)
        meta = { runId: summary.threadId ?? undefined, modelId: 'traecli' }
      } catch (error) {
        content = `Trae 启动失败：${error instanceof Error ? error.message : String(error)}`
      } finally {
        traeRuns.delete(id)
      }

      const finished = new Date().toISOString()
      const finalMessage = {
        id: placeholderId,
        taskId: task.id,
        projectId: project?.id ?? null,
        sender: 'agent' as const,
        content,
        agentId: 'trae-cli',
        agentName: 'Trae CLI',
        action: null,
        meta,
        createdAt: finished,
        updatedAt: finished,
        deletedAt: null,
      } satisfies ChatMessage
      try {
        await mutateLibrary(app, (current) => ({
          ...current,
          chatMessages: current.chatMessages.some((message) => message.id === placeholderId)
            ? current.chatMessages.map((message) =>
                message.id === placeholderId ? finalMessage : message,
              )
            : [...current.chatMessages, finalMessage],
        }))
      } catch {
        // the window is gone; the run is over either way
      }
    })()

    return { ok: true, started: true, taskId: task.id, cwd: repo.target }
  },

  /** Stage 18 — 黑板面板读取：状态 + 事件增量 + 资源占用。 */
  'blackboard:state': async ({ cursor }: { cursor?: number }, app: TinyApp) => {
    await ensureBlackboard(app)
    return {
      ok: true,
      snapshot: blackboardInstance ? blackboardInstance.snapshot(Number(cursor) || 0) : null,
      resources: resourcesInstance ? resourcesInstance.status() : null,
    }
  },

  /** Stage 18 — 黑板/模型写操作，与 MCP 工具共用同一个 handler。 */
  'blackboard:call': async (
    { tool, args }: { tool?: string; args?: Record<string, unknown> },
    app: TinyApp,
  ) => {
    const handler = await ensureBlackboard(app)
    return { ok: true, result: await handler(String(tool ?? ''), args ?? {}) }
  },

  /** Stage 20 — 导入本机 ChatRoom-4-Agent 黑板（只读镜像）。 */
  'room:import': async (_params: unknown, app: TinyApp) => importRoomBoardFromDisk(app),

  /** Stage 20 — 新建话题（可带首帖）。 */
  'room:createTopic': async (
    {
      roomId,
      title,
      kind,
      body,
    }: { roomId?: string; title?: string; kind?: 'note' | 'request'; body?: string },
    app: TinyApp,
  ) =>
    createRoomTopicSynced(
      roomStore(app),
      {
        roomId,
        title: String(title ?? ''),
        kind: kind === 'request' ? 'request' : 'note',
        body: String(body ?? ''),
        createdBy: (await readMachineName()) || 'human',
      },
      chatRoomService(),
    ),

  /** Stage 20 — 在话题下以 human 身份追加回复。 */
  'room:post': async (
    { topicId, body }: { topicId?: string; body?: string },
    app: TinyApp,
  ) =>
    postRoomPostSynced(
      roomStore(app),
      {
        topicId: String(topicId ?? ''),
        body: String(body ?? ''),
        sender: 'human',
      },
      chatRoomService(),
    ),

  /** Stage 20 — 标记话题已解决 / 重新打开。 */
  'room:resolve': async (
    { topicId, resolved }: { topicId?: string; resolved?: boolean },
    app: TinyApp,
  ) =>
    resolveRoomTopicSynced(
      roomStore(app),
      {
        topicId: String(topicId ?? ''),
        resolved: Boolean(resolved),
      },
      chatRoomService(),
    ),

  /** 注册一个外部 A2A 代理卡（同 room 内 id 唯一）。 */
  'room:addAgent': async (
    {
      roomId,
      name,
      url,
      description,
      agentId,
      skillId,
      timeoutMs,
    }: {
      roomId?: string
      name?: string
      url?: string
      description?: string
      agentId?: string | null
      skillId?: string | null
      timeoutMs?: number | null
    },
    app: TinyApp,
  ) =>
    addRoomAgent(roomStore(app), {
      roomId,
      name,
      url,
      description,
      agentId,
      skillId,
      timeoutMs,
    }),

  /** 删除（打墓碑）一个外部 A2A 代理卡。 */
  'room:removeAgent': async ({ id }: { id?: string }, app: TinyApp) =>
    removeRoomAgent(roomStore(app), String(id ?? '')),

  /** Stage 20 — 召唤 1–4 个 Agent 回答话题。 */
  'room:summon': async (
    { topicId, agentIds }: { topicId?: string; agentIds?: string[] },
    app: TinyApp,
  ) =>
    summonRoom(
      roomStore(app),
      {
        topicId: String(topicId ?? ''),
        agentIds: Array.isArray(agentIds) ? agentIds : [],
      },
      (params) => dispatchAgents(app, params),
    ),

  /** Stage 25 — ChatRoom 的实时 Agent 名册（无服务时为空）。 */
  'room:chatRoomAgents': async () => {
    const service = chatRoomService()
    return service ? listChatRoomAgents(service) : []
  },

  /** Stage 25 — 召唤 ChatRoom 自己的 Agent（A2A），回答落回同一话题。 */
  'room:summonAgent': async (
    { topicId, agentId, agentName }: { topicId?: string; agentId?: string; agentName?: string },
    app: TinyApp,
  ) => {
    const service = chatRoomService()
    if (!service) throw new Error('ChatRoom 服务未运行 / ChatRoom service is not running')
    return summonChatRoomAgent(
      roomStore(app),
      {
        topicId: String(topicId ?? ''),
        agentId: String(agentId ?? ''),
        agentName,
      },
      service,
    )
  },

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

  /** Stage 39 — which seat starts when a card lands in Doing. */
  'autopilot:get': async (_params: unknown, app: TinyApp) => {
    try {
      return (await app.store.get(AUTOPILOT_KEY)) ?? {}
    } catch {
      return {}
    }
  },
  'autopilot:set': async ({ configs }: { configs?: Record<string, unknown> }, app: TinyApp) => {
    await app.store.set(AUTOPILOT_KEY, configs ?? {})
    return { ok: true }
  },

  /** Stage 31 — installed? logged in? running? for the seat chips. */
  'seats:info': async ({ deep }: { deep?: boolean } = {}, app: TinyApp): Promise<SeatState> => {
    const paths = await app.paths()
    const seats = await probeSeats(paths.home, Boolean(deep))
    console.log('todo seats:', describeSeats(seats))
    return {
      seats,
      attached: seatAttached,
      models: seatModels,
      policies: seatPolicies,
      projectPolicies: seatProjectPolicies,
      at: new Date().toISOString(),
    }
  },

  /**
   * Stage 31 (S2) — send one message to a seat. Returns at once; the answer
   * arrives as `seat:event` pushes so the page can render it as it streams.
   */
  'seat:send': async (
    {
      threadKey,
      backend,
      cwd,
      text,
      projectId,
    }: { threadKey?: string; backend?: string; cwd?: string; text?: string; projectId?: string },
    app: TinyApp,
  ) => {
    const key = String(threadKey ?? '').trim()
    const dir = String(cwd ?? '').trim()
    const prompt = String(text ?? '').trim()
    const seat = backend === 'opencode' ? 'opencode' : backend === 'pi' ? 'pi' : null
    if (!key || !dir || !prompt || !seat) {
      return { ok: false, error: 'threadKey / cwd / text / backend are required' }
    }
    if (!(await exists(dir))) return { ok: false, error: `目录不存在：${dir}` }

    const policy = policyFor(
      seat as SeatIdAlias,
      seatPolicies,
      seatProjectPolicies,
      projectId ?? null,
    )
    const runId = `seat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    const emit = (event: SeatRunEvent) => {
      app.push('seat:event', event)
      if (event.kind === 'done' || event.kind === 'error') {
        void saveSeatThreads(app)
        updateTray(app)
      }
    }
    try {
      if (seat === 'pi') sendPi({ threadKey: key, cwd: dir, text: prompt, runId, emit, policy })
      else sendOpencode({ threadKey: key, cwd: dir, text: prompt, runId, emit, policy })
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    return { ok: true, runId }
  },

  /** S3 — the Allow / Deny answer for a gate request. */
  'seat:respond': async ({
    threadKey,
    requestId,
    allow,
  }: {
    threadKey?: string
    requestId?: string
    allow?: boolean
  }) => ({
    ok: respondPermission(String(threadKey ?? ''), String(requestId ?? ''), allow === true),
  }),

  'seat:threads': async () => seatThreads(),

  'seat:stop': async ({ threadKey }: { threadKey?: string } = {}, app: TinyApp) => {
    stopSeat(threadKey)
    await saveSeatThreads(app)
    return { ok: true }
  },

  'seats:set': async (
    patch: {
      projectId?: string
      attached?: string[]
      models?: Record<string, string>
      policies?: Record<string, string>
      projectPolicies?: ProjectPolicies
    },
    app: TinyApp,
  ) => {
    if (typeof patch.projectId === 'string') {
      const seats = normalizeAttached({ [patch.projectId]: patch.attached ?? [] })[patch.projectId] ?? []
      if (seats.length) seatAttached[patch.projectId] = seats
      else delete seatAttached[patch.projectId]
    }
    if (patch.models && typeof patch.models === 'object') {
      for (const [id, value] of Object.entries(patch.models)) {
        if (id !== 'pi' && id !== 'opencode') continue
        if (typeof value === 'string' && value.trim()) seatModels[id as SeatId] = value.trim()
        else delete seatModels[id as SeatId]
      }
    }
    if (patch.policies && typeof patch.policies === 'object') {
      for (const [id, value] of Object.entries(patch.policies)) {
        if (id !== 'pi' && id !== 'opencode') continue
        if (isSeatPolicy(value)) seatPolicies[id as SeatId] = value
        else delete seatPolicies[id as SeatId]
      }
    }
    if (patch.projectPolicies && typeof patch.projectPolicies === 'object') {
      for (const [projectId, value] of Object.entries(patch.projectPolicies)) {
        if (!projectId) continue
        const clean = normalizeProjectPolicies({ [projectId]: value })[projectId]
        if (clean) seatProjectPolicies[projectId] = clean
        else delete seatProjectPolicies[projectId]
      }
    }
    await saveSeats(app)
    return {
      attached: seatAttached,
      models: seatModels,
      policies: seatPolicies,
      projectPolicies: seatProjectPolicies,
    }
  },

  mcpStatus: async () => mcpStatus(),

  /** Stage 27 — tailnet sync: this device's endpoint and the peer settings. */
  'sync:info': async () => peerSettings(),

  'sync:setPeer': async (
    patch: Partial<{ peerUrl: string; peerToken: string; auto: boolean; intervalMinutes: number }>,
    app: TinyApp,
  ) => setPeerSettings(app, patch ?? {}),

  /** Pull / push / both against the configured peer. Never throws. */
  'sync:run': async ({ mode }: { mode?: PeerSyncMode } = {}, app: TinyApp) =>
    runPeerSync(app, mode ?? 'both'),

  /** Stage 12 — where the work ran: this machine's hostname. */
  'env:info': async () => ({ machine: await readMachineName() }),

  /** Live SKILL-ROUTE catalog (the page falls back to its bundled snapshot). */
  'skills:load': async () => readSkillCatalog(),

  /** One SKILL.md, for the preview pane. */
  'skills:doc': async ({ path }: { path: string }, app: TinyApp) => {
    const paths = await app.paths()
    return readSkillDoc(String(path ?? ''), paths.home)
  },

  /** Reveal a skill folder in Finder / Explorer. */
  'skills:reveal': async ({ path }: { path: string }, app: TinyApp) => {
    if (!path) return false
    await app.shell.reveal(path)
    return true
  },

  /**
   * Stage 10 — which providers have a key on this machine. Never returns a key,
   * only whether its environment variable is present and where it was read from.
   */
  'agents:env': async ({ providers }: { providers: AgentProvider[] }, app: TinyApp) => {
    const paths = await app.paths()
    return providerStatuses(Array.isArray(providers) ? providers : [], paths.data, paths.home)
  },

  /** Stage 11 — dispatch a prompt to one or more agents (parallel). */
  'agents:dispatch': async (
    params: {
      agentIds?: string[]
      role?: string
      taskType?: string
      prompt?: string
      taskId?: string | null
      projectId?: string | null
    },
    app: TinyApp,
  ) => dispatchAgents(app, params),

  /** Stage 10 — one tiny completion to prove endpoint + key + model id. */
  'agents:test': async (
    { provider, model }: { provider: AgentProvider; model: AgentModel },
    app: TinyApp,
  ) => {
    const paths = await app.paths()
    if (!provider || !model) throw new Error('provider and model are required')
    return testModel(provider, model, paths.data, paths.home)
  },

  /** Stage 7 — one bounded slice of a project's git history for the graph. */
  'git:graph': async ({ repo }: { repo: RepoRef }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return gitGraph({ kind, target: String(repo?.target ?? '') }, paths.cache, paths.home)
  },

  /** Stage 37 — the repository's working trees (read-only). */
  'git:worktrees': async ({ repo }: { repo: RepoRef }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return gitWorktrees({ kind, target: String(repo?.target ?? '') }, paths.home)
  },

  /** Stage 14 — one commit in full, for the right-hand pane on the Git tab. */
  'git:commit': async ({ repo, hash }: { repo: RepoRef; hash: string }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return gitCommitDetail({ kind, target: String(repo?.target ?? '') }, hash, paths.cache, paths.home)
  },

  /** Stage 15 — README / AGENTS / Stage / Snapshot of a project's folder. */
  'project:docs': async ({ repo }: { repo: RepoRef }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return projectDocs({ kind, target: String(repo?.target ?? '') }, paths.home)
  },

  /** Stage 28 — newest commit per project, for the suspend check. */
  'project:activity': async (
    { repos }: { repos?: { id: string; target: string }[] } = {},
    app: TinyApp,
  ) => {
    const paths = await app.paths()
    const wanted = (Array.isArray(repos) ? repos : [])
      .filter((item) => item && typeof item.id === 'string' && typeof item.target === 'string')
      .slice(0, 500)
    return { commits: await lastCommitTimes(wanted, paths.home) }
  },

  /** Stage 15 — one snapshot as a data URL (the webview cannot read file://). */
  'project:image': async ({ repo, rel }: { repo: RepoRef; rel: string }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return projectImage({ kind, target: String(repo?.target ?? '') }, rel, paths.home)
  },

  /** Stage 33 — dry run for the “add project” dialog. */
  'project:initPlan': async (input: Parameters<typeof planProjectInit>[0], app: TinyApp) => {
    const paths = await app.paths()
    return planProjectInit(input ?? { path: '', title: '', readme: '', stack: '' }, {
      home: paths.home,
      library: await currentLibrary(),
    })
  },

  /** Stage 33 — create `.ProjectTask/`, README, AGENTS.MD, Stage/init.md … */
  'project:init': async (input: Parameters<typeof runProjectInit>[0], app: TinyApp) => {
    const paths = await app.paths()
    const result = await runProjectInit(input ?? { path: '', title: '', readme: '', stack: '' }, {
      home: paths.home,
      library: await currentLibrary(),
    })
    if (!result.ok) return { ...result, projectId: null }

    // Adopt the folder right away: it may sit outside the configured scan
    // roots, and a project created in the app must appear on the board in the
    // same breath — not after the next scan.
    const folder = await inspectFolder(result.path)
    if (!folder?.hasFile) return { ...result, projectId: null }
    const plan = planScan(await currentLibrary(), [folder])
    if (plan.creates.length === 0 && plan.updates.length === 0) {
      const existing = (await currentLibrary()).projects.find(
        (project) => !project.deletedAt && project.key === result.key,
      )
      return { ...result, projectId: existing?.id ?? null }
    }
    const merged = await mutateLibrary(app, (library) => {
      const patches = new Map(plan.updates.map((update) => [update.id, update.patch]))
      const projects = library.projects.map((project) => {
        const patch = patches.get(project.id)
        return patch ? { ...project, ...patch } : project
      })
      return { ...library, projects: [...projects, ...plan.creates] }
    })
    const created = plan.creates[0]?.id ?? null
    const adopted =
      created ??
      merged.projects.find((project) => !project.deletedAt && project.key === result.key)?.id ??
      null
    updateTray(app)
    return { ...result, projectId: adopted }
  },

  /** Stage 26 — which folders a scan walks (Settings → Project folders). */
  'project:roots': async () => ({ roots: scanRoots }),

  'project:setRoots': async ({ roots }: { roots?: unknown }, app: TinyApp) => ({
    roots: await saveScanRoots(
      app,
      Array.isArray(roots) ? roots.filter((root): root is string => typeof root === 'string') : [],
    ),
  }),

  /**
   * Stage 26 — walk the roots for `.ProjectTask/project.json`.
   *
   * Read-only: the page decides what to adopt (shared/projectScan.planScan), so
   * the MCP server can run the same scan without the two disagreeing.
   */
  'project:scan': async ({ roots }: { roots?: string[] } = {}, app: TinyApp): Promise<ScanResult> => {
    const paths = await app.paths()
    const wanted = Array.isArray(roots) && roots.length ? roots : scanRoots
    return scanProjectFolders(wanted, paths.home)
  },

  /** Stage 26 — write `.ProjectTask/project.json` into one folder. */
  'project:writeFile': async ({
    path,
    project,
  }: { path?: string; project?: { key?: string } } = {}) => {
    const dir = String(path ?? '').trim()
    if (!dir) return { ok: false, error: 'path is required' }
    const found = await inspectFolder(dir)
    if (!found) return { ok: false, error: 'not a folder' }
    const library = await currentLibrary()
    const known = project?.key
      ? library.projects.find((item) => !item.deletedAt && item.key === project.key)
      : library.projects.find(
          (item) => !item.deletedAt && item.repo?.kind === 'local' && item.repo.target === dir,
        )
    const file = known
      ? projectFileFrom(known)
      : { key: found.key, title: found.key.replace(/-/g, ' '), color: '#6d5efc' }
    const written = await writeProjectFile(dir, file)
    if (!written) return { ok: false, error: 'folder is not writable' }
    return { ok: true, path: written, key: file.key, relative: PROJECT_FILE }
  },

  /**
   * Stage 26 — write the file for every project that has a local folder.
   * What the “make my existing projects distributable” button runs.
   */
  'project:adopt': async () => {
    const library = await currentLibrary()
    let written = 0
    const failed: { key: string; path: string }[] = []
    for (const project of library.projects) {
      if (project.deletedAt || project.repo?.kind !== 'local' || !project.repo.target) continue
      try {
        const path = await writeProjectFile(project.repo.target, projectFileFrom(project))
        if (path) written += 1
        else failed.push({ key: project.key, path: project.repo.target })
      } catch {
        failed.push({ key: project.key, path: project.repo.target })
      }
    }
    return { written, failed, relative: PROJECT_FILE }
  },

  /** Point the catalog at another SKILL-ROUTE checkout. */
  'skills:setRoot': async ({ path }: { path: string }, app: TinyApp) => {
    const next = String(path ?? '').trim()
    if (!next) return skillRouteDir
    skillRouteDir = next
    await app.store.set(SKILL_ROUTE_DIR_KEY, next)
    return skillRouteDir
  },

  mcpSetEnabled: async ({ enabled }: { enabled: boolean }, app: TinyApp) => {
    mcpEnabled = Boolean(enabled)
    await app.store.set('mcp.enabled', mcpEnabled)
    if (mcpEnabled) await startMcp(app)
    else await stopMcp(app)
    return mcpStatus()
  },

  mcpRotateToken: async ({}, app: TinyApp) => {
    mcpToken = makeToken()
    apiToken = makeToken()
    await app.store.set('mcp.token', mcpToken)
    await app.store.set('api.token', apiToken)
    const wasRunning = Boolean(mcp)
    await stopMcp(app)
    if (wasRunning) await startMcp(app)
    await writeMcpDescriptor(app)
    return mcpStatus()
  },

  /** Stage 23 — ChatRoom-4-Agent 生命周期。 */
  chatroomStatus: async () => chatRoom?.status() ?? null,

  chatroomRefresh: async () => chatRoom?.refresh() ?? null,

  chatroomStart: async () => chatRoom?.start() ?? null,

  chatroomStop: async () => chatRoom?.stop() ?? null,

  chatroomConfigure: async ({
    autoStart,
    url,
    command,
  }: {
    autoStart?: boolean
    url?: string
    command?: string
  }) => {
    if (url !== undefined && !isLoopbackUrl(url.trim())) {
      throw new Error('url must be a local http(s) URL (127.0.0.1 / localhost / [::1])')
    }
    return chatRoom?.configure({ autoStart, url, command }) ?? null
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
  await openDatabase()

  // Stage 27 — device-to-device sync over the tailnet. Reads/writes go through
  // the same mutateLibrary the MCP server uses, so a merged library lands on
  // the page exactly like an agent edit.
  await initPeerSync(app, {
    read: currentLibrary,
    write: (library) => mutateLibrary(app, () => library),
    onLog: (message) => console.log(`todo sync: ${message}`),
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
    .then((seats) => console.log(`todo seats: ${describeSeats(seats)}`))
    .catch(() => undefined)

  // MCP: localhost JSON-RPC for agents. The token is generated once and kept
  // in the app store; the endpoint is only reachable from this machine.
  try {
    const savedToken = await app.store.get('mcp.token')
    mcpToken = typeof savedToken === 'string' && savedToken.length >= 16 ? savedToken : makeToken()
    if (savedToken !== mcpToken) await app.store.set('mcp.token', mcpToken)

    const savedApiToken = await app.store.get('api.token')
    apiToken = typeof savedApiToken === 'string' && savedApiToken.length >= 16 ? savedApiToken : makeToken()
    if (savedApiToken !== apiToken) await app.store.set('api.token', apiToken)
    const savedPort = Number(await app.store.get('mcp.port'))
    if (savedPort > 0) mcpPort = savedPort
    const savedEnabled = await app.store.get('mcp.enabled')
    mcpEnabled = savedEnabled !== false
  } catch {
    mcpToken = mcpToken || makeToken()
    apiToken = apiToken || makeToken()
  }
  if (mcpEnabled) void startMcp(app)

  // Stage 23 — ChatRoom 作为本地 A2A 服务：启动探活，必要时拉起，退出回收。
  void ensureChatRoom(app)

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
export function onBeforeQuit(_info: unknown, _app: TinyApp): boolean {
  chatRoom?.shutdownSync()
  return true
}

export function onQuit(_app: TinyApp): void {
  chatRoom?.shutdownSync()
}

export function onLocale(locale: { language?: string } | null, app: TinyApp): void {
  app.push('locale', { language: detectNativeLang(locale?.language) })
}

/** `tiny-todo://projects/<key>/tasks/<id>` — bring the window up on that item. */
export function onOpenUrl(url: string, app: TinyApp): void {
  activate(app)
  app.push('open:uri', { url })
}
