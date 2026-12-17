import { describe, expect, it } from 'vitest'
import {
  buildContextTerms,
  createT3ReadService,
  createT3McpClient,
  endpointFromRuntime,
  matchProjects,
  rankThreadCandidates,
  resolveT3McpConfig,
  runtimePathForHome,
  type T3ProjectSummary,
  type T3ThreadSummary,
} from '../backend/t3'

type RpcBody = {
  id?: number | string
  method?: string
  params?: { name?: string; arguments?: Record<string, unknown> }
}

const PROJECTS: T3ProjectSummary[] = [
  {
    id: 'p1',
    title: 'Tiny-Todo',
    workspaceRoot: '/Users/mac/Programming/TinyJS/Tiny-Todo',
    repositoryIdentity: null,
  },
  {
    id: 'p2',
    title: 'Other App',
    workspaceRoot: '/Users/mac/Programming/Other',
    repositoryIdentity: null,
  },
]

const THREADS: T3ThreadSummary[] = [
  {
    projectId: 'p1',
    threadId: 't1',
    title: '修复设置页登录问题',
    status: 'idle',
    link: 'https://app.t3.codes/threads/repo/t1',
    updatedAt: '2026-12-17T03:00:00.000Z',
  },
  {
    projectId: 'p1',
    threadId: 't2',
    title: '修复设置页崩溃',
    status: 'running',
    link: 'https://app.t3.codes/threads/repo/t2',
    updatedAt: '2026-12-17T02:00:00.000Z',
  },
  {
    projectId: 'p1',
    threadId: 't3',
    title: 'Project Data Independence Issues',
    status: 'idle',
    updatedAt: '2026-12-17T01:00:00.000Z',
  },
  {
    projectId: 'p2',
    threadId: 't9',
    title: 'Other project thread',
    status: 'idle',
    updatedAt: '2026-12-17T00:00:00.000Z',
  },
]

function threadJson(thread: T3ThreadSummary): Record<string, unknown> {
  return {
    ...thread,
    link: thread.link ?? null,
    settled: thread.status === 'idle',
    parentThreadId: null,
    relationshipToParent: null,
  }
}

function mockMcp(options: {
  status?: number
  sse?: boolean
  reject?: Error
  toolError?: { isError: true; text: string }
} = {}) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: RpcBody }> = []
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (options.reject) throw options.reject
    const body = JSON.parse(String(init?.body)) as RpcBody
    const headers = (init?.headers ?? {}) as Record<string, string>
    calls.push({ url, headers, body })
    if (options.status && options.status >= 400) {
      return new Response('{"error":"invalid_mcp_credential"}', {
        status: options.status,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (body.method === 'initialize') {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            protocolVersion: '2025-06-18',
            capabilities: {},
            serverInfo: { name: 't3-code-mock', version: '1.0.0' },
          },
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json', 'mcp-session-id': 'sess_1' },
        },
      )
    }
    if (body.method === 'notifications/initialized') {
      return new Response(null, { status: 202 })
    }
    if (body.method === 'tools/call') {
      const name = body.params?.name
      const args = body.params?.arguments ?? {}
      if (options.toolError) {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              isError: true,
              content: [{ type: 'text', text: options.toolError.text }],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      let payload: unknown
      if (name === 't3_project_list') {
        payload = { projects: PROJECTS.map((p) => ({ ...p, hasCustomTitle: true })), nextCursor: null }
      } else if (name === 't3_thread_list') {
        const projectId = typeof args.projectId === 'string' ? args.projectId : null
        const threads = THREADS.filter((thread) => !projectId || thread.projectId === projectId)
        payload = {
          projectId,
          currentThreadId: null,
          threads: threads.map(threadJson),
          nextCursor: null,
          total: threads.length,
        }
      } else {
        payload = null
      }
      const result = {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
        structuredContent: payload,
      }
      const rpc = { jsonrpc: '2.0', id: body.id, result }
      if (options.sse) {
        return new Response(`event: message\ndata: ${JSON.stringify(rpc)}\n\n`, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        })
      }
      return new Response(JSON.stringify(rpc), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  return { fetchImpl, calls }
}

function makeService(
  mcp: ReturnType<typeof mockMcp>,
  taskTitles: Record<string, string> = { task_1: '修复设置页登录问题', task_2: '修复设置页崩溃' },
) {
  return createT3ReadService({
    config: { endpoint: 'http://127.0.0.1:3773/mcp', token: 'secret-token' },
    fetchImpl: mcp.fetchImpl,
    taskContext: async (ids) =>
      ids.map((id) => ({ id, title: taskTitles[id] })).filter((task) => task.title),
  })
}

/* ------------------------------------------------------------------ config */

describe('T3 MCP config', () => {
  it('reads endpoint and token from env without hard-coding either', () => {
    const resolved = resolveT3McpConfig({
      env: { T3_MCP_URL: 'http://127.0.0.1:9999/mcp', T3_MCP_BEARER_TOKEN: 'tok' },
    })
    expect(resolved).toEqual({
      ok: true,
      config: {
        endpoint: 'http://127.0.0.1:9999/mcp',
        token: 'tok',
        endpointSource: 'env',
      },
    })
  })

  it('falls back to the T3 runtime descriptor origin + /mcp', () => {
    const runtimeText = JSON.stringify({ origin: 'http://127.0.0.1:3773/', host: '127.0.0.1', port: 3773 })
    expect(endpointFromRuntime(runtimeText)).toBe('http://127.0.0.1:3773/mcp')
    const resolved = resolveT3McpConfig({
      env: { T3_MCP_BEARER_TOKEN: 'tok' },
      runtimeText,
      runtimePath: '/home/u/.t3/userdata/server-runtime.json',
    })
    expect(resolved.ok).toBe(true)
    if (resolved.ok) {
      expect(resolved.config.endpoint).toBe('http://127.0.0.1:3773/mcp')
      expect(resolved.config.endpointSource).toBe('runtime')
    }
  })

  it('returns structured unreachable / auth errors when config is missing', () => {
    expect(resolveT3McpConfig({ env: { T3_MCP_BEARER_TOKEN: 'tok' } })).toMatchObject({
      ok: false,
      code: 'unreachable',
    })
    expect(
      resolveT3McpConfig({ env: { T3_MCP_URL: 'http://127.0.0.1:3773/mcp' } }),
    ).toMatchObject({ ok: false, code: 'auth' })
  })

  it('resolves the runtime path from home and supports an override', () => {
    expect(runtimePathForHome('/Users/me')).toBe('/Users/me/.t3/userdata/server-runtime.json')
    expect(runtimePathForHome('/Users/me', { T3_MCP_RUNTIME_FILE: '/tmp/r.json' })).toBe('/tmp/r.json')
  })
})

/* ------------------------------------------------------------------- client */

describe('T3 MCP client', () => {
  it('performs initialize + initialized + tools/call with auth, protocol and session headers', async () => {
    const mcp = mockMcp()
    const client = createT3McpClient({
      endpoint: 'http://127.0.0.1:3773/mcp',
      token: 'secret-token',
      fetchImpl: mcp.fetchImpl,
    })
    const result = await client.listThreads({ projectId: 'p1' })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.projectId).toBe('p1')
      expect(result.threads.map((thread) => thread.threadId)).toEqual(['t1', 't2', 't3'])
      expect(result.threads[0]).toMatchObject({
        projectId: 'p1',
        threadId: 't1',
        title: '修复设置页登录问题',
        status: 'idle',
      })
    }
    expect(mcp.calls.map((call) => call.body.method)).toEqual([
      'initialize',
      'notifications/initialized',
      'tools/call',
    ])
    const call = mcp.calls[2]
    expect(call.url).toBe('http://127.0.0.1:3773/mcp')
    expect(call.headers.authorization).toBe('Bearer secret-token')
    expect(call.headers['mcp-protocol-version']).toBe('2025-06-18')
    expect(call.headers['mcp-session-id']).toBe('sess_1')
    expect(call.body.params).toMatchObject({
      name: 't3_thread_list',
      arguments: { projectId: 'p1', limit: 100 },
    })
  })

  it('parses SSE (text/event-stream) tool responses', async () => {
    const mcp = mockMcp({ sse: true })
    const client = createT3McpClient({
      endpoint: 'http://127.0.0.1:3773/mcp',
      token: 'tok',
      fetchImpl: mcp.fetchImpl,
    })
    const result = await client.listProjects()
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.projects.map((project) => project.title)).toEqual(['Tiny-Todo', 'Other App'])
    }
  })

  it('maps HTTP 401/403 to auth and network/503 to unreachable', async () => {
    const unauthorized = mockMcp({ status: 401 })
    const client = createT3McpClient({
      endpoint: 'http://127.0.0.1:3773/mcp',
      token: 'bad',
      fetchImpl: unauthorized.fetchImpl,
    })
    expect(await client.listProjects()).toMatchObject({ ok: false, code: 'auth' })

    const down = mockMcp({ reject: new Error('connect ECONNREFUSED') })
    const offline = createT3McpClient({
      endpoint: 'http://127.0.0.1:3773/mcp',
      token: 'tok',
      fetchImpl: down.fetchImpl,
    })
    expect(await offline.listProjects()).toMatchObject({ ok: false, code: 'unreachable' })

    const serverError = mockMcp({ status: 503 })
    const broken = createT3McpClient({
      endpoint: 'http://127.0.0.1:3773/mcp',
      token: 'tok',
      fetchImpl: serverError.fetchImpl,
    })
    expect(await broken.listProjects()).toMatchObject({ ok: false, code: 'unreachable' })
  })

  it('never calls write tools: only project/thread list tools are sent', async () => {
    const mcp = mockMcp()
    const service = makeService(mcp)
    await service.resolveTargetThread({ todoProject: 'TinyTodo', hint: '设置页' })
    const toolNames = mcp.calls
      .filter((call) => call.body.method === 'tools/call')
      .map((call) => call.body.params?.name)
    expect(toolNames).toEqual(['t3_project_list', 't3_thread_list'])
    expect(toolNames.some((name) => /launch|send|update|delete|create/.test(name ?? ''))).toBe(false)
  })
})

/* ------------------------------------------------------------------ service */

describe('T3 read-only service', () => {
  it('lists threads with required fields for a project or all projects', async () => {
    const mcp = mockMcp()
    const service = makeService(mcp)
    const projectResult = await service.listThreads({ projectId: 'p1' })
    expect(projectResult.ok).toBe(true)
    if (projectResult.ok) {
      expect(projectResult.threads).toHaveLength(3)
      expect(projectResult.threads[0]).toMatchObject({
        projectId: 'p1',
        threadId: 't1',
        title: '修复设置页登录问题',
        status: 'idle',
      })
    }
    const allResult = await service.listThreads({ allProjects: true })
    expect(allResult.ok).toBe(true)
    if (allResult.ok) expect(allResult.threads).toHaveLength(4)
    const threadCalls = mcp.calls.filter((call) => call.body.params?.name === 't3_thread_list')
    expect(threadCalls[0].body.params?.arguments).toMatchObject({ projectId: 'p1' })
    expect(threadCalls[1].body.params?.arguments).toMatchObject({ allProjects: true })
  })

  it('returns a single candidate when exactly one thread matches the hint', async () => {
    const mcp = mockMcp()
    const service = makeService(mcp)
    const result = await service.resolveTargetThread({
      todoProject: 'TinyTodo',
      taskIds: [],
      hint: 'Project Data Independence',
    })
    expect(result).toMatchObject({
      ok: true,
      match: 'single',
      thread: {
        projectId: 'p1',
        threadId: 't3',
        title: 'Project Data Independence Issues',
        status: 'idle',
      },
    })
    if (result.ok && result.match === 'single') {
      expect(result.candidates.map((thread) => thread.threadId)).toEqual(['t3'])
      expect(result.thread.link).toBeUndefined()
    }
  })

  it('returns candidates without guessing when multiple threads match task context', async () => {
    const mcp = mockMcp()
    const service = makeService(mcp)
    const result = await service.resolveTargetThread({
      todoProject: 'Tiny-Todo',
      taskIds: ['task_1', 'task_2'],
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.match).toBe('multiple')
      if (result.match === 'multiple') {
        expect(result.candidates.map((thread) => thread.threadId).sort()).toEqual(['t1', 't2'])
        expect('thread' in result).toBe(false)
      }
    }
  })

  it('returns no_match when no project, thread or context matches', async () => {
    const mcp = mockMcp()
    const service = makeService(mcp)
    expect(await service.resolveTargetThread({ todoProject: 'TinyTodo', hint: '完全无关xyz' })).toMatchObject({
      ok: false,
      code: 'no_match',
    })
    expect(await service.resolveTargetThread({ todoProject: 'Unknown Project', hint: 'x' })).toMatchObject({
      ok: false,
      code: 'no_match',
    })
    expect(await service.resolveTargetThread({ todoProject: '', hint: 'x' })).toMatchObject({
      ok: false,
      code: 'no_match',
    })
  })

  it('returns auth / unreachable instead of throwing on MCP failures', async () => {
    const unauthorized = mockMcp({ status: 401 })
    const authService = makeService(unauthorized)
    expect(
      await authService.resolveTargetThread({ todoProject: 'TinyTodo', hint: '设置页' }),
    ).toMatchObject({ ok: false, code: 'auth' })

    const down = mockMcp({ reject: new Error('ECONNREFUSED') })
    const offline = makeService(down)
    expect(await offline.listThreads({ projectId: 'p1' })).toMatchObject({
      ok: false,
      code: 'unreachable',
    })
  })

  it('reports missing token config as auth before any network call', async () => {
    const mcp = mockMcp()
    const service = createT3ReadService({
      config: () =>
        resolveT3McpConfig({ env: { T3_MCP_URL: 'http://127.0.0.1:3773/mcp' } }),
      fetchImpl: mcp.fetchImpl,
    })
    expect(
      await service.resolveTargetThread({ todoProject: 'TinyTodo', hint: '设置页' }),
    ).toMatchObject({ ok: false, code: 'auth' })
    expect(mcp.calls).toHaveLength(0)
  })
})

/* ------------------------------------------------------------- pure matching */

describe('T3 matching helpers', () => {
  it('matches TinyTodo project names to T3 titles/workspace regardless of punctuation', () => {
    expect(matchProjects(PROJECTS, 'tinytodo').map((project) => project.id)).toEqual(['p1'])
    expect(matchProjects(PROJECTS, 'Tiny-Todo').map((project) => project.id)).toEqual(['p1'])
    expect(matchProjects(PROJECTS, 'Other').map((project) => project.id)).toEqual(['p2'])
    expect(matchProjects(PROJECTS, 'Missing')).toEqual([])
  })

  it('builds context terms from hint and task titles, deduplicated', () => {
    const terms = buildContextTerms(
      ' 修复 ',
      [{ id: 'task_1', title: '修复' }, { id: 'task_2', title: '登录页面' }],
      ['task_1'],
    )
    expect(terms).toEqual(['修复', '登录页面'])
  })

  it('ranks matching threads by relevance and ignores subagent threads', () => {
    const ranked = rankThreadCandidates(
      [
        ...THREADS,
        {
          projectId: 'p1',
          threadId: 'sub',
          title: '修复设置页子任务',
          status: 'idle',
          relationshipToParent: 'subagent',
        },
      ],
      ['修复设置页'],
    )
    expect(ranked.map((thread) => thread.threadId)).toEqual(['t2', 't1'])
  })
})
