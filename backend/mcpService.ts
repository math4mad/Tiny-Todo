/**
 * The MCP endpoint: token/port/enabled settings, server lifecycle, the
 * `mcp.json` descriptor other agents read, and the status the UI shows.
 */
import { createMcpServer, PROTOCOL_VERSIONS, type McpServerHandle } from './mcp'
import { ensureBlackboard } from './blackboardService'
import { chatRoomService, chatroomLifecycle, importRoomBoardFromDisk } from './chatroomService'
import { dispatchAgents } from './agentDispatch'
import { currentLibrary, mutateLibrary, recordAudit } from './storage'
import { readSkillCatalog } from './skillRoute'
import { currentScanRoots } from './projectRoots'
import { providerStatuses, testModel } from './agents'
import { projectDocs, projectImage } from './docs'
import { listRepoFiles, readRepoFile } from './codeView'
import { gitCommitDetail, gitFileDiff, gitGraph } from './git'
import { projectFileFrom } from '../src/shared/projectFile'
import { scanProjectFolders, writeProjectFile } from './projectScan'
import { readProjectBoard } from './projectBoard'
import { respondPermission, seatPolicy, sendPi, sendOpencode } from './seatRuntime'
import { saveSeatThreads } from './seatPrefs'
import { runtimeHealth } from './runtime'
import { logRuntime } from './runtimeLog'
import type { SeatRunEvent } from '../src/shared/seatChat'

/** Default localhost port for the MCP endpoint. */
const MCP_PORT = 7317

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

function makeToken(): string {
  const bytes = new Uint8Array(18)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}


export function mcpStatus() {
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

 * Stage 10 — hand other agents the connection details.
 *
 * Agents and MCP clients cannot read the app's store, so the live URL + token
 * are mirrored to a file next to the app data whenever the server starts or its
 * token is rotated. That is the file to point a new client at instead of
 * copy-pasting a token that may have changed since.
 */
export async function writeMcpDescriptor(app: TinyApp): Promise<string | null> {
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


export async function startMcp(app: TinyApp): Promise<McpServerHandle | null> {
  if (mcp) return mcp
  if (!mcpEnabled) return null
  if (mcpStarting) return mcpStarting

  mcpStarting = (async () => {
    try {
      const blackboardHandler = await ensureBlackboard(app)
      const version = (await app.info()).version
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
        version,
        // P1-1 — GET /health answers with the same picture as 设置 → 运行状态.
        health: () =>
          runtimeHealth({
            version,
            role: 'mcp',
            protocol: PROTOCOL_VERSIONS[0],
            mcp: { enabled: mcpEnabled, running: Boolean(mcp), port: mcp ? mcp.port : mcpPort },
          }),
        store: {
          read: currentLibrary,
          // P0-3 — tool calls are MCP, unless the HTTP library API says otherwise.
          write: (mutate, source = 'mcp') => mutateLibrary(app, mutate, { source }),
        },
        onActivity: ({ tool, at }) => {
          mcpCalls += 1
          mcpLastCallAt = at
          // Metadata only (tool names), never the arguments a caller sent.
          logRuntime('mcp', `tool ${tool}`)
          app.push('mcp:activity', { tool, at, calls: mcpCalls })
        },
        onLog: (message) => console.log(`todo mcp: ${message}`),
        tokenHint: `${(await app.paths()).data}/mcp.json`,
        catalog: async () => (await readSkillCatalog()).catalog,
        // Stage 26：项目文件夹自带的 .ProjectTask/project.json。
        projectScan: async (roots) => {
          const paths = await app.paths()
          return scanProjectFolders(roots && roots.length ? roots : currentScanRoots(), paths.home)
        },
        scanRoots: () => currentScanRoots(),
        writeProjectFile: async (dir, file) => writeProjectFile(dir, file),
        projectFileFor: (project) => projectFileFrom(project),
        readProjectBoard: async (dir) => {
          const paths = await app.paths()
          return readProjectBoard(dir, paths.home)
        },
        // Stage 20：网页端/本机触发同一段 ChatRoom 黑板导入。
        importRooms: () => importRoomBoardFromDisk(app),
        // Stage 25：写黑板时同步到运行中的 ChatRoom（读也走同一个 /board）。
        roomService: chatRoomService,
        // Stage 23：ChatRoom A2A 服务由 MCP 也能查看/拉起/停止。
        chatroom: chatroomLifecycle(),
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
          // Stage 42 — read-only code view over the same registered repo.
          files: async (repo) => {
            const paths = await app.paths()
            return listRepoFiles(repo, paths.home)
          },
          file: async (repo, rel) => {
            const paths = await app.paths()
            return readRepoFile(repo, rel, paths.home)
          },
          fileDiff: async (repo, rel, hash) => {
            const paths = await app.paths()
            return gitFileDiff(repo, rel, hash, paths.cache, paths.home)
          },
          commit: async (repo, hash) => {
            const paths = await app.paths()
            return gitCommitDetail(repo, hash, paths.cache, paths.home)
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
      logRuntime('mcp', `listening on port ${mcp.port}`)
      if (descriptor) console.log(`todo mcp: connection details in ${descriptor}`)
      return mcp
    } catch (error) {
      mcpError = error instanceof Error ? error.message : String(error)
      app.push('mcp:status', mcpStatus())
      console.error('todo mcp: failed to start', error)
      logRuntime('mcp', `failed to start: ${mcpError}`, 'error')
      return null
    } finally {
      mcpStarting = null
    }
  })()

  return mcpStarting
}

export async function stopMcp(app: TinyApp): Promise<void> {
  const running = mcp
  mcp = null
  if (running) {
    try {
      await running.close()
    } catch {
      // already closed
    }
    logRuntime('mcp', 'stopped')
  }
  app.push('mcp:status', mcpStatus())
}

/**
 * Stage 12 — the name of this machine, so a to-do can record where the work ran.
 * Asked of `hostname` once and cached; the environment covers a PATH without it,
 * and `''` is a fine answer because the field is free text.

/**
 * Tokens, port and the enabled flag live in the app store. Called once from
 * init(); the server itself starts later so a slow blackboard cannot block the
 * window.
 */
export async function initMcpSettings(app: TinyApp): Promise<void> {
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
}

export function mcpEnabledNow(): boolean {
  return mcpEnabled
}

/** Turn the server on or off and persist the choice. */
export async function setMcpEnabled(app: TinyApp, enabled: boolean) {
  mcpEnabled = Boolean(enabled)
  await app.store.set('mcp.enabled', mcpEnabled)
  if (mcpEnabled) await startMcp(app)
  else await stopMcp(app)
  return mcpStatus()
}

/** Rotate both tokens (a leaked agent config is the usual reason). */
export async function rotateMcpTokens(app: TinyApp) {
  mcpToken = makeToken()
  apiToken = makeToken()
  await app.store.set('mcp.token', mcpToken)
  await app.store.set('api.token', apiToken)
  const wasRunning = Boolean(mcp)
  await stopMcp(app)
  logRuntime('security', 'mcp + api tokens rotated')
  if (wasRunning) await startMcp(app)
  await writeMcpDescriptor(app)
  // P0-3 — a rotated token invalidates every agent config that held the old one.
  recordAudit({
    action: 'mcp.token.rotate',
    source: 'ui',
    target: 'mcp+api',
    detail: wasRunning ? 'server restarted' : 'server stopped',
    result: 'ok',
  })
  return mcpStatus()
}
