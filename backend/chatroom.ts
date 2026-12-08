/**
 * Stage 23 — ChatRoom-4-Agent lifecycle.
 *
 * Tiny-Todo treats ChatRoom as a local service: on boot it probes
 * `http://127.0.0.1:8797/health`, starts the app when it is down, and closes
 * only the process it started itself. A service somebody else launched (the
 * ChatRoom window, `tinyjs dev`, a manual command) is reported as external and
 * is never killed.
 *
 * The module stays free of tiny/tjs imports: the supervisor takes `spawn`,
 * `probe` and `sleep` as injected functions so tests drive it without opening
 * a window or a port.
 */
import type {
  ChatRoomConfig,
  ChatRoomHealth,
  ChatRoomLaunchSource,
  ChatRoomState,
  ChatRoomStatus,
  Library,
} from '../src/shared/types'

export const CHATROOM_DEFAULT_URL = 'http://127.0.0.1:8797'
export const CHATROOM_DEV_URL = 'http://127.0.0.1:5273'
export const CHATROOM_PROBE_TIMEOUT_MS = 800
export const CHATROOM_START_TIMEOUT_MS = 12_000
export const CHATROOM_POLL_INTERVAL_MS = 400
export const CHATROOM_STOP_GRACE_MS = 3_000
/** How much child output is kept for the error message. */
export const CHATROOM_LOG_LIMIT = 4_000

export interface LaunchTarget {
  argv: string[]
  cwd?: string
  /** extra environment for the child (a dev entry needs TINYJS_LAUNCHER) */
  env?: Record<string, string>
  source: ChatRoomLaunchSource
  label: string
}

export interface ChatRoomProcess {
  pid: number
  kill(signal?: 'SIGTERM' | 'SIGKILL'): void
  wait(): Promise<{ exit_status: number | null }>
}

interface AnyRecord {
  [key: string]: unknown
}

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null
}

/** Only local services are allowed: this URL is probed on every boot. */
export function isLoopbackUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    const host = url.hostname.toLowerCase()
    return host === '127.0.0.1' || host === 'localhost' || host === '[::1]'
  } catch {
    return false
  }
}

/** Config from storage, with the defaults that make a fresh install work. */
export function parseChatRoomConfig(raw: unknown): ChatRoomConfig {
  const record = isRecord(raw) ? raw : {}
  const url = typeof record.url === 'string' && isLoopbackUrl(record.url.trim())
    ? record.url.trim().replace(/\/+$/, '')
    : CHATROOM_DEFAULT_URL
  return {
    autoStart: record.autoStart === undefined ? true : Boolean(record.autoStart),
    url,
    command: typeof record.command === 'string' ? record.command.trim() : '',
  }
}

export function commandArgv(command: string): string[] {
  return command
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

function healthNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** One `GET /health`; null means "not answering", never throws. */
export async function probeChatRoom(
  url: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = CHATROOM_PROBE_TIMEOUT_MS,
): Promise<ChatRoomHealth | null> {
  if (!isLoopbackUrl(url)) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(`${url.replace(/\/+$/, '')}/health`, {
      signal: controller.signal,
      redirect: 'error',
    })
    if (!response.ok) return null
    const payload: unknown = await response.json()
    if (!isRecord(payload) || payload.ok === false) return null
    return {
      name: typeof payload.name === 'string' ? payload.name : 'ChatRoom-4-Agent',
      version: typeof payload.version === 'string' ? payload.version : '',
      agents: healthNumber(payload.agents),
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export interface ResolveLaunchInput {
  /** explicit argv override from settings */
  command?: string
  /** environment for `CHATROOM_LAUNCH` / `CHATROOM_DIR` */
  env?: Record<string, string | undefined>
  home: string
  /** the ChatRoom source checkout, if the todo library knows it */
  repoPath?: string | null
  exists: (path: string) => Promise<boolean>
  /** the dev server must answer, otherwise `tjs run` would open a blank window */
  devServerUp: () => Promise<boolean>
}

/**
 * What to start, in order: explicit command, `CHATROOM_LAUNCH`, the installed
 * `.app`, then the dev checkout with its Vite server running. Nothing here
 * assumes the ChatRoom repo is on this machine.
 */
export async function resolveLaunchTarget(
  input: ResolveLaunchInput,
): Promise<LaunchTarget | null> {
  const env = input.env ?? {}
  const explicit = (input.command ?? '').trim() || (env.CHATROOM_LAUNCH ?? '').trim()
  if (explicit) {
    const argv = commandArgv(explicit)
    if (argv.length === 0) return null
    return { argv, source: input.command?.trim() ? 'command' : 'env', label: explicit }
  }

  const macBinary = 'Contents/MacOS/ChatRoom-4-Agent'
  for (const base of ['/Applications', `${input.home}/Applications`]) {
    const binary = `${base}/ChatRoom-4-Agent.app/${macBinary}`
    if (await input.exists(binary)) {
      return { argv: [binary], source: 'app', label: binary }
    }
  }

  const repo = (input.repoPath ?? '').trim()
  if (!repo) return null
  const tjsBin = `${input.home}/.tinyjs/bin/tjs`
  const entry = `${repo}/.build/app/entry.js`
  if (!(await input.exists(tjsBin)) || !(await input.exists(entry))) return null
  if (!(await input.devServerUp())) return null
  // `tjs run entry.js` needs the launcher; the dev CLI exports it, but a
  // packaged Tiny-Todo has no such env and must point at the native one.
  const launcher = `${input.home}/.tinyjs/native/launcher-macos`
  const launchEnv = (await input.exists(launcher)) ? { TINYJS_LAUNCHER: launcher } : undefined
  return {
    argv: [tjsBin, 'run', entry],
    cwd: repo,
    env: launchEnv,
    source: 'dev',
    label: `${tjsBin} run ${entry}`,
  }
}

/** 'ChatRoom-4-Agent' → 'chatroom-4-agent' (project keys are stable slugs). */
export const CHATROOM_PROJECT_KEY = 'chatroom-4-agent'

/** Local checkout of ChatRoom, taken from the mirrored todo project. */
export function chatRoomRepoPath(library: Library): string | null {
  const project = library.projects.find(
    (item) => item.key === CHATROOM_PROJECT_KEY && !item.deletedAt,
  )
  const repo = project?.repo
  return repo && repo.kind === 'local' ? repo.target : null
}

export interface CreateSupervisorOptions {
  config: ChatRoomConfig
  probe: (url: string) => Promise<ChatRoomHealth | null>
  launch: () => Promise<LaunchTarget | null>
  spawn: (target: LaunchTarget) => ChatRoomProcess
  /** persist config changes made from the UI */
  persist?: (config: ChatRoomConfig) => Promise<void> | void
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  startTimeoutMs?: number
  pollIntervalMs?: number
  stopGraceMs?: number
}

export interface ChatRoomSupervisor {
  status(): ChatRoomStatus
  /** probe; start only when nothing answers and autoStart is on */
  boot(): Promise<ChatRoomStatus>
  start(): Promise<ChatRoomStatus>
  stop(): Promise<ChatRoomStatus>
  refresh(): Promise<ChatRoomStatus>
  configure(patch: Partial<ChatRoomConfig>): Promise<ChatRoomStatus>
  /** child stdout/stderr, kept as a bounded tail for error messages */
  appendLog(chunk: string): void
  /** last-resort synchronous SIGTERM for `onBeforeQuit` / `onQuit` */
  shutdownSync(): void
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function createChatRoomSupervisor(options: CreateSupervisorOptions): ChatRoomSupervisor {
  const sleep = options.sleep ?? realSleep
  const now = options.now ?? Date.now
  const startTimeoutMs = options.startTimeoutMs ?? CHATROOM_START_TIMEOUT_MS
  const pollIntervalMs = options.pollIntervalMs ?? CHATROOM_POLL_INTERVAL_MS
  const stopGraceMs = options.stopGraceMs ?? CHATROOM_STOP_GRACE_MS

  let config = { ...options.config }
  let state: ChatRoomState = 'stopped'
  let health: ChatRoomHealth | null = null
  let error: string | null = null
  let source: ChatRoomLaunchSource | null = null
  let command: string[] | null = null
  let child: ChatRoomProcess | null = null
  let starting: Promise<ChatRoomStatus> | null = null
  let log = ''

  function appendLog(chunk: string): void {
    log = `${log}${chunk}`
    if (log.length > CHATROOM_LOG_LIMIT) log = log.slice(-CHATROOM_LOG_LIMIT)
  }

  function logTail(): string {
    const lines = log
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    return lines.slice(-4).join('\n')
  }

  function status(): ChatRoomStatus {
    return {
      state,
      url: config.url,
      managed: Boolean(child),
      pid: child?.pid ?? null,
      health,
      error,
      source,
      command,
      autoStart: config.autoStart,
    }
  }

  async function probeNow(): Promise<ChatRoomHealth | null> {
    const result = await options.probe(config.url)
    if (result) {
      health = result
      state = 'running'
      if (!child) source = null
    }
    return result
  }

  async function doStart(): Promise<ChatRoomStatus> {
    if (child) {
      const ready = await probeNow()
      if (ready) {
        state = 'running'
        error = null
        return status()
      }
      // our previous child is not answering: replace it
      try {
        child.kill('SIGTERM')
      } catch {
        // already gone
      }
      child = null
    }

    const already = await probeNow()
    if (already) {
      state = 'running'
      error = null
      source = null
      return status()
    }
    health = null

    const target = await options.launch()
    if (!target) {
      state = 'stopped'
      source = null
      command = null
      error = `ChatRoom-4-Agent 未就绪：未安装应用且 ${CHATROOM_DEV_URL} 开发服务器未运行。设置 CHATROOM_LAUNCH 或启动 ChatRoom 后再试。`
      return status()
    }

    source = target.source
    command = target.argv
    error = null
    log = ''
    state = 'starting'

    let process: ChatRoomProcess
    try {
      process = options.spawn(target)
    } catch (spawnError) {
      state = 'error'
      error = `启动失败：${spawnError instanceof Error ? spawnError.message : String(spawnError)}`
      return status()
    }

    child = process
    let exited = false
    void process.wait().then(
      () => {
        exited = true
      },
      () => {
        exited = true
      },
    )

    const deadline = now() + startTimeoutMs
    while (now() < deadline) {
      await sleep(pollIntervalMs)
      const ready = await options.probe(config.url)
      if (ready) {
        health = ready
        state = 'running'
        return status()
      }
      if (exited) break
    }

    const tail = logTail()
    try {
      process.kill('SIGTERM')
    } catch {
      // already gone
    }
    if (child === process) child = null
    state = 'error'
    health = null
    error = exited
      ? `ChatRoom 进程已退出，A2A 没有起来${tail ? `：${tail}` : ''}`
      : `等待 ${Math.round(startTimeoutMs / 1000)}s 后 A2A 仍未响应${tail ? `：${tail}` : ''}`
    return status()
  }

  async function start(): Promise<ChatRoomStatus> {
    if (starting) return starting
    starting = doStart().finally(() => {
      starting = null
    })
    return starting
  }

  async function stop(): Promise<ChatRoomStatus> {
    if (!child) {
      const running = await options.probe(config.url)
      if (running) {
        health = running
        state = 'running'
        error = 'ChatRoom 由外部启动，Tiny-Todo 不会停止它不是自己拉起的进程。'
      } else {
        health = null
        state = 'stopped'
        error = null
      }
      return status()
    }

    const process = child
    child = null
    source = null
    health = null
    try {
      process.kill('SIGTERM')
    } catch {
      // already gone
    }
    const exited = await Promise.race([
      process.wait().then(() => true, () => true),
      sleep(stopGraceMs).then(() => false),
    ])
    if (!exited) {
      try {
        process.kill('SIGKILL')
      } catch {
        // already gone
      }
      await Promise.race([process.wait().catch(() => undefined), sleep(500)])
    }
    state = 'stopped'
    error = null
    return status()
  }

  async function refresh(): Promise<ChatRoomStatus> {
    const running = await options.probe(config.url)
    if (running) {
      health = running
      state = 'running'
      if (!child) source = null
      return status()
    }
    health = null
    if (state !== 'starting') state = child ? 'error' : 'stopped'
    if (child) error = 'A2A 服务没有响应'
    return status()
  }

  async function configure(patch: Partial<ChatRoomConfig>): Promise<ChatRoomStatus> {
    const merged = parseChatRoomConfig({ ...config, ...patch })
    config = merged
    if (options.persist) await options.persist(merged)
    return status()
  }

  return {
    status,
    async boot() {
      const running = await options.probe(config.url)
      if (running) {
        health = running
        state = 'running'
        source = null
        return status()
      }
      if (!config.autoStart) {
        state = 'stopped'
        return status()
      }
      return start()
    },
    start,
    stop,
    refresh,
    configure,
    appendLog,
    shutdownSync() {
      if (!child) return
      try {
        child.kill('SIGTERM')
      } catch {
        // already gone
      }
      child = null
      state = 'stopped'
      health = null
    },
  }
}
