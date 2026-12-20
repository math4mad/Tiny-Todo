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
 * links, seats, runs); shared helpers are in `./mcp/present.ts`.
 */
import { createId, type Library, type RepoRef } from '../src/shared/types'
import { buildHealth } from '../src/shared/health'
import { parseTodoRoute, parseTodoUri, projectRef } from '../src/shared/uri'
import { matchResearchDoc, matchStageDoc } from '../src/shared/docs'
import { isKnownRepo } from './projectAccess'
import { apiTokenMatches, isLoopbackHost } from './apiAuth'
import {
  findMemo,
  findProject,
  isOpen,
  nowIso,
  presentMemo,
  presentProject,
  presentTask,
} from './mcp/present'
import { createTodoToolDispatcher, effectiveToolDefinitions } from './mcp/dispatch'
import {
  buildMcpInstructions,
  normalizeMcpToolPolicy,
  toolDisabledError,
} from '../src/shared/mcpTools'
import { RpcToolError, type Json, type McpOptions } from './mcp/types'

export type { McpOptions, McpStore } from './mcp/types'
export { RpcToolError } from './mcp/types'

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

interface RpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Json
}

export interface McpServerHandle {
  port: number
  url: string
  sseUrl: string
  close(): Promise<void>
}

export function createMcpServer(options: McpOptions): { start(): Promise<McpServerHandle> } {
  const { store, token, apiToken, version } = options
  const log = options.onLog ?? (() => {})
  const sessions = new Map<string, ReadableStreamDefaultController<Uint8Array>>()
  const encoder = new TextEncoder()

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

  const dispatcher = createTodoToolDispatcher({ store, options, log })
  const callTool = (name: string, args: Json): Promise<Json> => dispatcher.callTool(name, args)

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
          instructions: buildMcpInstructions(
            normalizeMcpToolPolicy(await options.toolPolicy?.()),
          ),
        })
      }
      case 'notifications/initialized':
      case 'notifications/cancelled':
      case 'initialized':
        return null
      case 'ping':
        return respond({})
      case 'tools/list': {
        const policy = normalizeMcpToolPolicy(await options.toolPolicy?.())
        return respond({ tools: effectiveToolDefinitions(policy) })
      }
      case 'tools/call': {
        const name = String(message.params?.name ?? '')
        const args = (message.params?.arguments ?? {}) as Json
        try {
          const policy = normalizeMcpToolPolicy(await options.toolPolicy?.())
          const blocked = toolDisabledError(name, policy)
          if (blocked) throw new RpcToolError(blocked)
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
            {
              uriTemplate: 'tiny-todo://projects/{projectKey}/stages/{stageFile}',
              name: 'Stage note',
              title: 'One Stage/ audit note',
              description: 'Markdown text of a Stage/*.md file addressed by project key and file name.',
              mimeType: 'text/markdown',
            },
            {
              uriTemplate: 'tiny-todo://projects/{projectKey}/research/{researchFile}',
              name: 'Research report',
              title: 'One Research/ report',
              description: 'Markdown text of a Research/*.md file addressed by project key and file name.',
              mimeType: 'text/markdown',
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

        // Stage 85 — Stage/*.md notes are addressable resources too.
        const normalizedUri = uri.replace(/^todo:\/\//, 'tiny-todo://')
        const route = parseTodoRoute(normalizedUri)
        if (route?.kind === 'stage') {
          const project = findProject(library, route.project)
          if (!project) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `No project with key ${route.project}` },
            }
          }
          if (!project.repo || project.repo.kind !== 'local') {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `Project ${projectRef(project)} has no local folder with Stage/ notes` },
            }
          }
          if (!options.project?.docs) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: 'Stage documents are not available in this runtime' },
            }
          }
          const docs = await options.project.docs(project.repo)
          const doc = matchStageDoc(docs.stages, route.stage)
          if (!doc) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `No stage ${route.stage} in ${projectRef(project)}` },
            }
          }
          options.onActivity?.({ tool: 'resources/read', at: nowIso() })
          return respond({
            contents: [{ uri, mimeType: 'text/markdown', text: doc.text }],
          })
        }

        // Research/*.md reports are addressable resources too.
        if (route?.kind === 'research') {
          const project = findProject(library, route.project)
          if (!project) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `No project with key ${route.project}` },
            }
          }
          if (!project.repo || project.repo.kind !== 'local') {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `Project ${projectRef(project)} has no local folder with Research/ reports` },
            }
          }
          if (!options.project?.docs) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: 'Research documents are not available in this runtime' },
            }
          }
          const docs = await options.project.docs(project.repo)
          const doc = matchResearchDoc(docs.research, route.research)
          if (!doc) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `No research report ${route.research} in ${projectRef(project)}` },
            }
          }
          options.onActivity?.({ tool: 'resources/read', at: nowIso() })
          return respond({
            contents: [{ uri, mimeType: 'text/markdown', text: doc.text }],
          })
        }

        // Project-scoped resources: both tiny-todo:// and todo:// schemes.
        const link = parseTodoUri(normalizedUri)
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
