/**
 * MCP (Model Context Protocol) server for Todo.
 *
 * Runs inside the tinyjs backend on 127.0.0.1 so agents (Claude Desktop,
 * Codex, pi, …) can read and write the same library the UI sees. Two
 * transports are exposed:
 *
 *   POST /mcp                      streamable HTTP (JSON-RPC in, JSON out)
 *   GET  /sse + POST /messages     legacy HTTP+SSE transport
 *
 * Every mutation goes through the same write queue as the page's saves, is
 * merged item-by-item with what is on disk, and is pushed back to the page
 * as `sync:remote` so the window updates live.
 *
 * This file is the transport + JSON-RPC router. The tools themselves live in
 * `./mcp/tools/*`, one module per domain (tasks, projects, memos, skills,
 * links, rooms, seats, agents, chat); shared helpers are in `./mcp/present.ts`.
 */
import { createId, type Library, type RepoRef } from '../src/shared/types'
import { buildHealth } from '../src/shared/health'
import { addRoomAgent, createRoom, removeRoomAgent, setRoomPreset, summonRoom } from './rooms'
import { isRoomPresetArtifactId, isRoomPresetFlow, isRoomPresetId } from '../src/lib/roomPresets'
import { chatThreadKey, isChatEffort } from '../src/shared/chatModel'
import { stopChatRun } from './chatRuns'
import {
  createRoomTopicSynced,
  listChatRoomAgents,
  postRoomPostSynced,
  resolveRoomTopicSynced,
  summonChatRoomAgent,
} from './chatRoomBridge'
import { parseTodoUri, projectRef } from '../src/shared/uri'
import { isKnownRepo } from './projectAccess'
import { blackboardTools } from './blackboardApi'
import { apiTokenMatches, isLoopbackHost } from './apiAuth'
import {
  findMemo,
  findProject,
  isOpen,
  nowIso,
  presentMemo,
  presentProject,
  presentTask,
  text,
} from './mcp/present'
import { sendChatToAgents } from './mcp/chat'
import { RpcToolError, type Json, type McpOptions, type ToolCallContext } from './mcp/types'
import { linksTools, handleLinks } from './mcp/tools/links'
import { tasksTools, handleTasks } from './mcp/tools/tasks'
import { projectsTools, handleProjects } from './mcp/tools/projects'
import { proposalsTools, handleProposals } from './mcp/tools/proposals'
import { memosTools, handleMemos } from './mcp/tools/memos'
import { skillsTools, handleSkills } from './mcp/tools/skills'
import { roomsTools, handleRooms } from './mcp/tools/rooms'
import { seatsTools, handleSeats } from './mcp/tools/seats'
import { agentsTools, handleAgents } from './mcp/tools/agents'
import { chatTools, handleChat } from './mcp/tools/chat'

export type { McpOptions, McpStore } from './mcp/types'
export { RpcToolError } from './mcp/types'
export { splitChatAction, sendChatToAgents } from './mcp/chat'
export type { ChatSendParams, ChatSendResult } from './mcp/chat'

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

interface RpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Json
}

const TOOLS = [
  ...blackboardTools(),
  ...tasksTools,
  ...projectsTools,
  ...proposalsTools,
  ...memosTools,
  ...skillsTools,
  ...linksTools,
  ...roomsTools,
  ...seatsTools,
  ...agentsTools,
  ...chatTools,
]

export interface McpServerHandle {
  port: number
  url: string
  sseUrl: string
  close(): Promise<void>
}

const HANDLERS = [
  handleRooms,
  handleTasks,
  handleProjects,
  handleProposals,
  handleMemos,
  handleSkills,
  handleLinks,
  handleAgents,
  handleSeats,
  handleChat,
]

export function createMcpServer(options: McpOptions): { start(): Promise<McpServerHandle> } {
  const { store, token, apiToken, version } = options
  const log = options.onLog ?? (() => {})
  const sessions = new Map<string, ReadableStreamDefaultController<Uint8Array>>()
  /** Stage 3: web pages subscribed to chat changes (SSE), one controller each. */
  const chatClients = new Set<ReadableStreamDefaultController<Uint8Array>>()
  const encoder = new TextEncoder()

  function broadcastChat(payload: unknown) {
    const data = JSON.stringify(payload)
    for (const controller of chatClients) send(controller, 'chat', data)
  }

  const authorize = (request: Request): boolean => {
    const header = request.headers.get('authorization') ?? ''
    if (header === `Bearer ${token}`) return true
    const url = new URL(request.url)
    return url.searchParams.get('token') === token
  }

  function send(controller: ReadableStreamDefaultController<Uint8Array>, event: string, data: string) {
    try {
      controller.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`))
    } catch {
      // the stream is gone; the session will be cleaned up on close
    }
  }

  async function callTool(name: string, args: Json): Promise<Json> {
    // Stage 18：黑板与模型能力不读写 library，交给独立 handler。
    if (
      name.startsWith('blackboard_') ||
      name.startsWith('model_') ||
      name.startsWith('sync_')
    ) {
      if (!options.blackboard) throw new RpcToolError('Blackboard is not available')
      const result = await options.blackboard(name, args)
      options.onActivity?.({ tool: name, at: nowIso() })
      return text(result)
    }

    const ctx: ToolCallContext = {
      name,
      args,
      library: await store.read(),
      stamp: nowIso(),
      store,
      options,
      broadcastChat,
      log,
    }
    for (const handler of HANDLERS) {
      const result = await handler(ctx)
      if (result !== null) return result
    }
    throw new RpcToolError(`Unknown tool: ${name}`)
  }

  async function handleRpc(message: RpcRequest): Promise<Json | null> {
    const id = message.id ?? null
    const respond = (result: unknown): Json => ({ jsonrpc: '2.0', id, result })

    switch (message.method) {
      case 'initialize': {
        const requested = message.params?.protocolVersion
        const protocolVersion =
          typeof requested === 'string' && PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : PROTOCOL_VERSIONS[0]
        return respond({
          protocolVersion,
          capabilities: { tools: { listChanged: false }, resources: { subscribe: false } },
          serverInfo: { name: 'todo', title: 'Todo', version },
          instructions:
            'Todo is a local task manager with a kanban board, markdown memos, a Skill browser and a link shelf. Read with list_tasks/board/get_task/list_memos/list_skills/list_links, write with create_task/update_task/complete_task/move_task/delete_task, create_memo/update_memo/delete_memo, add_skill_to_project/remove_skill_from_project and add_link/delete_link. Dates are local YYYY-MM-DD keys; `when` accepts today, tomorrow, someday or a date. Memos are markdown and addressable as tiny-todo://memos/<id>; skills as tiny-todo://skills/<skill-id>; shelf links open in an app window by URL.',
        })
      }
      case 'notifications/initialized':
      case 'notifications/cancelled':
      case 'initialized':
        return null
      case 'ping':
        return respond({})
      case 'tools/list':
        return respond({ tools: TOOLS })
      case 'tools/call': {
        const name = String(message.params?.name ?? '')
        const args = (message.params?.arguments ?? {}) as Json
        try {
          const result = await callTool(name, args)
          return respond(result)
        } catch (error) {
          if (error instanceof RpcToolError) {
            return respond({
              content: [{ type: 'text', text: error.message }],
              isError: true,
            })
          }
          return {
            jsonrpc: '2.0',
            id,
            error: {
              code: -32603,
              message: error instanceof Error ? error.message : String(error),
            },
          }
        }
      }
      case 'resources/list':
        return respond({
          resources: [
            {
              uri: 'todo://library',
              name: 'Todo library',
              title: 'Whole library',
              description: 'Every task, project, area and tag as JSON.',
              mimeType: 'application/json',
            },
            {
              uri: 'todo://board',
              name: 'Kanban board',
              title: 'Board',
              description: 'The four kanban columns with their cards.',
              mimeType: 'application/json',
            },
          ],
        })
      case 'resources/templates/list':
        return respond({
          resourceTemplates: [
            {
              uriTemplate: 'tiny-todo://projects/{projectKey}/tasks',
              name: 'Project tasks',
              title: 'Tasks in a project',
              description:
                'Open to-dos of the project with this key (also served as todo://projects/<key>/tasks).',
              mimeType: 'application/json',
            },
            {
              uriTemplate: 'tiny-todo://projects/{projectKey}/tasks/{taskId}',
              name: 'Project task',
              title: 'One to-do of a project',
              description: 'A single to-do addressed through its project.',
              mimeType: 'application/json',
            },
            {
              uriTemplate: 'tiny-todo://memos/{memoId}',
              name: 'Memo',
              title: 'One markdown memo',
              description: 'A memo with its body, pinned flag and attached to-do.',
              mimeType: 'application/json',
            },
            {
              uriTemplate: 'tiny-todo://projects/{projectKey}/tasks/{taskId}/memos/{memoId}',
              name: 'Task memo',
              title: 'One memo addressed through its to-do',
              description: 'A memo in the context of the project and to-do it belongs to.',
              mimeType: 'application/json',
            },
          ],
        })
      case 'resources/read': {
        const uri = String(message.params?.uri ?? '')
        const library = await store.read()
        if (uri === 'todo://library') {
          return respond({
            contents: [
              { uri, mimeType: 'application/json', text: JSON.stringify(library) },
            ],
          })
        }
        if (uri === 'todo://board') {
          const result = await callTool('board', {})
          return respond({
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: (result.content as { text: string }[])[0].text,
              },
            ],
          })
        }

        // Project-scoped resources: both tiny-todo:// and todo:// schemes.
        const link = parseTodoUri(uri.replace(/^todo:\/\//, 'tiny-todo://'))
        if (link?.memoId) {
          const memo = findMemo(library, link.memoId)
          if (!memo) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `No memo ${link.memoId}` },
            }
          }
          return respond({
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(presentMemo(library, memo), null, 2),
              },
            ],
          })
        }
        if (link?.project && /tasks/.test(uri)) {
          const project = findProject(library, link.project)
          if (!project) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `No project with key ${link.project}` },
            }
          }
          if (link.taskId) {
            const task = library.tasks.find(
              (item) => item.id === link.taskId && !item.deletedAt && item.projectId === project.id,
            )
            if (!task) {
              return {
                jsonrpc: '2.0',
                id,
                error: { code: -32602, message: `No to-do ${link.taskId} in ${projectRef(project)}` },
              }
            }
            return respond({
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(presentTask(library, task), null, 2),
                },
              ],
            })
          }
          const tasks = library.tasks
            .filter((task) => task.projectId === project.id && isOpen(task))
            .sort((a, b) => a.order - b.order)
            .map((task) => presentTask(library, task))
          options.onActivity?.({ tool: 'resources/read', at: nowIso() })
          return respond({
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(
                  { project: presentProject(library, project), count: tasks.length, tasks },
                  null,
                  2,
                ),
              },
            ],
          })
        }
        return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource ${uri}` } }
      }
      case 'prompts/list':
        return respond({ prompts: [] })
      default:
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${message.method}` },
        }
    }
  }

  async function handleHttp(body: unknown): Promise<{ status: number; payload: unknown }> {
    const messages = Array.isArray(body) ? (body as RpcRequest[]) : [body as RpcRequest]
    if (!messages.length) {
      return { status: 400, payload: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Empty batch' } } }
    }
    const responses: Json[] = []
    for (const message of messages) {
      if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
        responses.push({
          jsonrpc: '2.0',
          id: (message as RpcRequest)?.id ?? null,
          error: { code: -32600, message: 'Invalid Request' },
        })
        continue
      }
      const result = await handleRpc(message)
      if (result) responses.push(result)
    }
    if (!responses.length) return { status: 202, payload: null }
    return {
      status: 200,
      payload: Array.isArray(body) ? responses : responses[0],
    }
  }

  function jsonHeaders(extra: Record<string, string> = {}) {
    return {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'access-control-allow-headers':
        'authorization, content-type, mcp-protocol-version, x-todo-api-token',
      'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
      ...extra,
    }
  }

  function json(payload: unknown, status = 200, extra: Record<string, string> = {}) {
    return new Response(JSON.stringify(payload), { status, headers: jsonHeaders(extra) })
  }

  const fetchHandler = async (request: Request): Promise<Response> => {
    const url = new URL(request.url)

    /** 同源 JSON 路由共用：解析失败返回 null。 */
    const readJson = async (): Promise<Record<string, unknown> | null> => {
      try {
        const parsed = await request.json()
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
      } catch {
        return null
      }
    }

    /** Stage 24: 只允许读库里已经登记过的仓库，避免 /api 变成任意路径读取。 */
    const allowedRepo = async (): Promise<RepoRef | null> => {
      const kind = url.searchParams.get('kind') === 'remote' ? 'remote' : 'local'
      const target = (url.searchParams.get('target') ?? '').trim()
      const library = await options.store.read()
      return isKnownRepo(library, kind, target) ? { kind, target } : null
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: jsonHeaders() })
    }

    if (url.pathname === '/health') {
      // P1-1 — same shape as the peer server's /health and 设置 → 运行状态.
      if (options.health) {
        try {
          return json(await options.health())
        } catch (error) {
          return json({ ok: false, name: 'todo', version, error: String(error) }, 500)
        }
      }
      return json({
        ...buildHealth({ role: 'mcp', version, protocol: PROTOCOL_VERSIONS[0] }),
        logs: [],
      })
    }

    // 页面 API 只接受 loopback Host，并校验 Vite 代理注入的共享 token。
    // 浏览器不持有 token；直接访问后端端口或将来暴露的 A2A 端口都必须带它。
    if (url.pathname.startsWith('/api/')) {
      if (!isLoopbackHost(request.headers.get('host'))) {
        return json({ error: 'Forbidden host' }, 403)
      }
      if (!apiTokenMatches(request.headers, apiToken)) {
        return json({ error: 'Unauthorized' }, 401, { 'www-authenticate': 'Bearer' })
      }
    }

    // Web 端跨设备同步：同源（经 Vite 代理）读写库，复用桌面端的合并逻辑。
    // 只监听 127.0.0.1，外部仅能通过 tailnet 的 dev server 访问。
    if (url.pathname === '/api/library') {
      if (request.method === 'GET') return json(await options.store.read())
      if (request.method === 'PUT' || request.method === 'POST') {
        let body: unknown
        try {
          body = await request.json()
        } catch {
          return json({ error: 'Parse error' }, 400)
        }
        const record = body as { library?: Library }
        const incoming = record.library ?? (body as Library)
        const next = await options.store.write(() => incoming, 'ui')
        return json({ library: next })
      }
      return json({ error: 'Method not allowed' }, 405)
    }

    // Stage 24 — 网页端（经 Tailscale 直连 dev server）读项目文档 / Git 图 / 快照。
    // 取代 Stage 20 的 public/projects 快照包；仓库必须已经在库里登记。
    if (url.pathname === '/api/project/docs' || url.pathname === '/api/project/git') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405)
      if (!options.project) return json({ error: 'Project reading is not available' }, 503)
      const repo = await allowedRepo()
      if (!repo) return json({ error: 'Unknown project repo' }, 404)
      return json(
        url.pathname === '/api/project/docs'
          ? await options.project.docs(repo)
          : await options.project.graph(repo),
      )
    }

    // Stage 42 — the read-only code view (web build reads it through /api).
    if (url.pathname === '/api/project/files' && request.method === 'GET') {
      if (!options.project?.files) return json({ error: 'Project reading is not available' }, 503)
      const repo = await allowedRepo()
      if (!repo) return json({ error: 'Unknown project repo' }, 404)
      return json(await options.project.files(repo))
    }

    if (url.pathname === '/api/project/file' && request.method === 'GET') {
      if (!options.project?.file) return json({ error: 'Project reading is not available' }, 503)
      const repo = await allowedRepo()
      if (!repo) return json({ error: 'Unknown project repo' }, 404)
      return json(await options.project.file(repo, url.searchParams.get('rel') ?? ''))
    }

    if (url.pathname === '/api/project/git/commit' && request.method === 'GET') {
      if (!options.project?.commit) return json({ error: 'Project reading is not available' }, 503)
      const repo = await allowedRepo()
      if (!repo) return json({ error: 'Unknown project repo' }, 404)
      return json(await options.project.commit(repo, url.searchParams.get('hash') ?? ''))
    }

    if (url.pathname === '/api/project/file/diff' && request.method === 'GET') {
      if (!options.project?.fileDiff) return json({ error: 'Project reading is not available' }, 503)
      const repo = await allowedRepo()
      if (!repo) return json({ error: 'Unknown project repo' }, 404)
      return json(
        await options.project.fileDiff(
          repo,
          url.searchParams.get('rel') ?? '',
          url.searchParams.get('hash') ?? '',
        ),
      )
    }

    if (url.pathname === '/api/project/image' && request.method === 'GET') {
      if (!options.project) return json({ error: 'Project reading is not available' }, 503)
      const repo = await allowedRepo()
      if (!repo) return json({ error: 'Unknown project repo' }, 404)
      const image = await options.project.image(repo, url.searchParams.get('rel') ?? '')
      if (!image.ok || !image.dataUrl) {
        return json({ error: image.error ?? 'Image not found' }, 404)
      }
      // `<img src>` 直接指向这里，所以回原始字节而不是 data URL。
      const mime = image.dataUrl.slice(5, image.dataUrl.indexOf(';')) || 'image/png'
      const binary = atob(image.dataUrl.slice(image.dataUrl.indexOf(',') + 1))
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
      return new Response(bytes, {
        headers: { 'content-type': mime, 'cache-control': 'no-store' },
      })
    }

    // Stage 3: chat updates without polling. The page only needs the task id;
    // it then reloads the library through /api/library and merges as usual.
    if (url.pathname === '/api/chat/events' && request.method === 'GET') {
      let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controllerRef = controller
          chatClients.add(controller)
          send(controller, 'ready', JSON.stringify({ ok: true }))
        },
        cancel() {
          if (controllerRef) chatClients.delete(controllerRef)
        },
      })
      return new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
        },
      })
    }

    // Stage 2: one user message → one or more built-in agent replies.
    if (url.pathname === '/api/chat/send' && request.method === 'POST') {
      if (!options.dispatch) return json({ error: 'Agent dispatch is not available' }, 503)
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return json({ error: 'Parse error' }, 400)
      }
      const record = body as {
        taskId?: unknown
        task?: unknown
        projectId?: unknown
        project?: unknown
        text?: unknown
        agentId?: unknown
        agentIds?: unknown
      }
      const taskId = typeof record.taskId === 'string' ? record.taskId : typeof record.task === 'string' ? record.task : ''
      const projectId =
        typeof record.projectId === 'string'
          ? record.projectId
          : typeof record.project === 'string'
            ? record.project
            : ''
      const text = typeof record.text === 'string' ? record.text : ''
      const modelId = typeof record.modelId === 'string' && record.modelId ? record.modelId : null
      const effort = isChatEffort(record.effort) ? record.effort : null
      const agentIds = [
        ...(Array.isArray(record.agentIds)
          ? record.agentIds.filter((id): id is string => typeof id === 'string')
          : []),
        ...(typeof record.agentId === 'string' ? [record.agentId] : []),
      ]
      try {
        const result = await sendChatToAgents({
          store,
          dispatch: options.dispatch,
          taskId,
          projectId,
          text,
          agentIds,
          modelId,
          effort,
        })
        options.onActivity?.({ tool: 'chat_send', at: nowIso() })
        broadcastChat({
          type: 'chat',
          taskId: taskId || null,
          projectId: projectId || null,
          source: 'agent',
          count: result.replies.length,
        })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    // P1-3 — 停止这个线程正在跑的那一轮。线程键与 `chat:send` 一致。
    if (url.pathname === '/api/chat/stop' && request.method === 'POST') {
      const body = await readJson()
      const record = (body ?? {}) as { taskId?: unknown; projectId?: unknown }
      const taskId = typeof record.taskId === 'string' ? record.taskId : null
      const projectId = typeof record.projectId === 'string' ? record.projectId : null
      const stopped = stopChatRun(chatThreadKey({ taskId, projectId }))
      if (stopped) options.onActivity?.({ tool: 'chat_stop', at: nowIso() })
      return json({ ok: true, stopped })
    }

    // Stage 20: 从本机导入 ChatRoom-4-Agent 的黑板镜像。网页端跨设备时
    // 后端读不到文件，会以 400 + JSON 错误返回，前端可原样展示。
    if (url.pathname === '/api/rooms/import' && request.method === 'POST') {
      if (!options.importRooms) return json({ ok: false, error: 'Room import is not available' }, 503)
      try {
        const result = await options.importRooms()
        options.onActivity?.({ tool: 'room_import', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    // Stage 20：网页端写黑板镜像。与上面的导入一样，只在能读到本地库的
    // 后端上可用；跨设备失败时以 400 JSON 返回，前端原样展示。
    if (url.pathname === '/api/rooms/topics' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const result = await createRoomTopicSynced(store, {
          roomId:
            typeof body.roomId === 'string'
              ? body.roomId
              : typeof body.room === 'string'
                ? body.room
                : undefined,
          title: String(body.title ?? ''),
          kind: body.kind === 'request' ? 'request' : 'note',
          body: typeof body.body === 'string' ? body.body : '',
          createdBy: typeof body.createdBy === 'string' && body.createdBy ? body.createdBy : 'human',
        }, options.roomService?.() ?? null)
        options.onActivity?.({ tool: 'room_create_topic', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    // P1-2：从协作预设新建房间。
    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const presetId = isRoomPresetId(body.presetId) ? body.presetId : null
        const result = await createRoom(store, { title: String(body.title ?? ''), presetId })
        options.onActivity?.({ tool: 'room_create', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    // P1-2：切换预设，或一键转自定义（presetId: null）。
    if (url.pathname === '/api/rooms/preset' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const result = await setRoomPreset(store, {
          roomId: String(body.roomId ?? body.room ?? ''),
          presetId:
            body.presetId === null
              ? null
              : isRoomPresetId(body.presetId)
                ? body.presetId
                : undefined,
          seats: typeof body.seats === 'number' ? body.seats : undefined,
          flow: isRoomPresetFlow(body.flow) ? body.flow : undefined,
          review: typeof body.review === 'boolean' ? body.review : undefined,
          artifacts: Array.isArray(body.artifacts)
            ? body.artifacts.filter(isRoomPresetArtifactId)
            : undefined,
        })
        options.onActivity?.({ tool: 'room_preset', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    // 外部代理卡：注册与删除。鉴权与上面的 /api/* 完全一致。
    if (url.pathname === '/api/rooms/agents' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const result = await addRoomAgent(store, {
          roomId:
            typeof body.roomId === 'string'
              ? body.roomId
              : typeof body.room === 'string'
                ? body.room
                : '',
          name: String(body.name ?? ''),
          url: String(body.url ?? ''),
          description: typeof body.description === 'string' ? body.description : '',
          agentId: typeof body.agentId === 'string' ? body.agentId : null,
          skillId: typeof body.skillId === 'string' ? body.skillId : null,
          timeoutMs: typeof body.timeoutMs === 'number' ? body.timeoutMs : undefined,
        })
        options.onActivity?.({ tool: 'room_agent_add', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    const roomAgentPrefix = '/api/rooms/agents/'
    if (url.pathname.startsWith(roomAgentPrefix) && request.method === 'DELETE') {
      let id: string
      try {
        id = decodeURIComponent(url.pathname.slice(roomAgentPrefix.length))
      } catch {
        return json({ ok: false, error: 'Invalid agent id' }, 400)
      }
      try {
        const result = await removeRoomAgent(store, id)
        options.onActivity?.({ tool: 'room_agent_remove', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    if (url.pathname === '/api/rooms/posts' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const result = await postRoomPostSynced(store, {
          topicId: String(body.topicId ?? body.topic ?? ''),
          body: String(body.body ?? ''),
          sender: body.sender === 'agent' ? 'agent' : 'human',
          agentId: typeof body.agentId === 'string' ? body.agentId : undefined,
          agentName: typeof body.agentName === 'string' ? body.agentName : undefined,
        }, options.roomService?.() ?? null)
        options.onActivity?.({ tool: 'room_post', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    if (url.pathname === '/api/rooms/resolve' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const result = await resolveRoomTopicSynced(store, {
          topicId: String(body.topicId ?? body.topic ?? ''),
          resolved: body.resolved !== false,
        }, options.roomService?.() ?? null)
        options.onActivity?.({ tool: 'room_resolve', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    // Stage 25 — ChatRoom 实时名册与「召唤它自己的 Agent」。
    if (url.pathname === '/api/chatroom/agents' && request.method === 'GET') {
      const service = options.roomService?.() ?? null
      if (!service) return json({ ok: true, agents: [] })
      try {
        return json({ ok: true, agents: await listChatRoomAgents(service) })
      } catch (error) {
        return json(
          { ok: false, agents: [], error: error instanceof Error ? error.message : String(error) },
          502,
        )
      }
    }

    if (url.pathname === '/api/chatroom/summon' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      const service = options.roomService?.() ?? null
      if (!service) return json({ ok: false, error: 'ChatRoom service is not running' }, 503)
      try {
        const result = await summonChatRoomAgent(
          store,
          {
            topicId: String(body.topicId ?? body.topic ?? ''),
            agentId: String(body.agentId ?? ''),
            agentName: typeof body.agentName === 'string' ? body.agentName : undefined,
          },
          service,
        )
        options.onActivity?.({ tool: 'room_summon_chatroom', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    if (url.pathname === '/api/rooms/summon' && request.method === 'POST') {
      if (!options.dispatch) return json({ ok: false, error: 'Agent dispatch is not available' }, 503)
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const result = await summonRoom(
          store,
          {
            topicId: String(body.topicId ?? body.topic ?? ''),
            agentIds: Array.isArray(body.agentIds)
              ? body.agentIds.filter((id): id is string => typeof id === 'string')
              : [],
            instruction: typeof body.instruction === 'string' ? body.instruction : undefined,
          },
          (params) => options.dispatch!(params),
        )
        options.onActivity?.({ tool: 'room_summon', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    if (!authorize(request)) {
      const hint = options.tokenHint
        ? `send 'Authorization: Bearer <token>' (or ?token=<token>). The token is in Todo → Settings → MCP`
        : 'send the token in the Authorization header'
      return json(
        {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32001,
            message: `Unauthorized — ${hint}${options.tokenHint ? `, also written to ${options.tokenHint}` : ''}`,
          },
        },
        401,
        { 'www-authenticate': 'Bearer' },
      )
    }

    if (url.pathname === '/mcp' && request.method === 'POST') {
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400)
      }
      const { status, payload } = await handleHttp(body)
      if (payload === null) return new Response(null, { status, headers: jsonHeaders() })
      return json(payload, status)
    }

    if (url.pathname === '/sse' && request.method === 'GET') {
      const sessionId = createId('sess')
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          sessions.set(sessionId, controller)
          send(controller, 'endpoint', `/messages?sessionId=${sessionId}&token=${encodeURIComponent(token)}`)
        },
        cancel() {
          sessions.delete(sessionId)
        },
      })
      return new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
          'access-control-allow-origin': '*',
        },
      })
    }

    if (url.pathname === '/messages' && request.method === 'POST') {
      const sessionId = url.searchParams.get('sessionId') ?? ''
      const controller = sessions.get(sessionId)
      if (!controller) return json({ error: 'Unknown session' }, 404)
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return json({ error: 'Parse error' }, 400)
      }
      const { payload } = await handleHttp(body)
      if (payload) {
        const messages = Array.isArray(payload) ? payload : [payload]
        for (const message of messages) send(controller, 'message', JSON.stringify(message))
      }
      return new Response('Accepted', { status: 202, headers: jsonHeaders() })
    }

    return json({ error: 'Not found' }, 404)
  }

  return {
    async start(): Promise<McpServerHandle> {
      const tryServe = (port: number) =>
        tjs.serve({ fetch: fetchHandler, port, listenIp: '127.0.0.1' })

      let server: ReturnType<typeof tjs.serve>
      try {
        server = tryServe(options.port)
      } catch {
        log(`port ${options.port} busy, picking a free one`)
        server = tryServe(0)
      }

      const port = server.port
      const base = `http://127.0.0.1:${port}`

      return {
        port,
        url: `${base}/mcp`,
        sseUrl: `${base}/sse`,
        async close() {
          for (const controller of sessions.values()) {
            try {
              controller.close()
            } catch {
              // already closed
            }
          }
          sessions.clear()
          await server.close()
        },
      }
    },
  }
}
