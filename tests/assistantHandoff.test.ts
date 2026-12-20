import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  agentTaskUri,
  buildHandoffDraft,
  redactSecrets,
} from '../src/shared/handoff'
import {
  buildTodoRouteUri,
  parseRouteHash,
  parseTodoRoute,
  routeHash,
} from '../src/shared/uri'
import { deriveTodoRoute } from '../src/lib/router'
import { ALL_TASKS } from '../src/shared/filters'

const T1 = '2026-12-10T01:00:00.000Z'

const hoisted = vi.hoisted(() => ({
  library: null as ReturnType<typeof normalizeLibrary> | null,
  audits: [] as unknown[],
}))

vi.mock('../backend/storage', () => ({
  currentLibrary: async () => hoisted.library,
  recordAudit: (entry: unknown) => hoisted.audits.push(entry),
  mutateLibrary: async () => {
    throw new Error('handoff must not mutate the library')
  },
}))

vi.mock('../backend/machine', () => ({
  readMachineName: async () => 'TestMac',
}))

import {
  handoffReceipt,
  handoffTargets,
  sendHandoff,
} from '../backend/assistantHandoff'
import { createT3McpClient, createT3ReadService } from '../backend/t3'

const TOKEN = 'secret-handoff-token-3879'

const PROJECTS = [
  { id: 'p1', title: 'Tiny-Todo', workspaceRoot: '/work/Tiny-Todo', repositoryIdentity: null },
  { id: 'p2', title: 'Other App', workspaceRoot: '/work/Other', repositoryIdentity: null },
]

const THREADS = [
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
]

type RpcBody = {
  id?: number | string
  method?: string
  params?: { name?: string; arguments?: Record<string, unknown> }
}

function threadJson(thread: (typeof THREADS)[number]) {
  return {
    ...thread,
    settled: thread.status === 'idle',
    parentThreadId: null,
    relationshipToParent: null,
  }
}

function mockT3(options: { failHttp?: number; failTool?: string; timedOut?: boolean } = {}) {
  const calls: Array<{ body: RpcBody; headers: Record<string, string> }> = []
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as RpcBody
    const headers = (init?.headers ?? {}) as Record<string, string>
    calls.push({ body, headers })
    if (options.failHttp && body.method !== 'notifications/initialized') {
      return new Response(JSON.stringify({ error: 'invalid_mcp_credential', token: TOKEN }), {
        status: options.failHttp,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (body.method === 'initialize') {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'mock' } },
        }),
        { status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': 's1' } },
      )
    }
    if (body.method === 'notifications/initialized') {
      return new Response(null, { status: 202 })
    }
    if (body.method === 'tools/call') {
      if (options.failTool) {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              isError: true,
              content: [{ type: 'text', text: `${options.failTool} ${TOKEN}` }],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      const name = body.params?.name
      const args = body.params?.arguments ?? {}
      let payload: unknown = null
      if (name === 't3_project_list') {
        payload = { projects: PROJECTS, nextCursor: null }
      } else if (name === 't3_thread_list') {
        const projectId = typeof args.projectId === 'string' ? args.projectId : null
        const threads = THREADS.filter((thread) => !projectId || thread.projectId === projectId)
        payload = {
          projectId,
          threads: threads.map(threadJson),
          nextCursor: null,
          total: threads.length,
        }
      } else if (name === 't3_thread_send') {
        payload = {
          threadId: args.threadId,
          messageId: 'msg_1',
          runId: 'run_1',
          link: 'https://app.t3.codes/threads/repo/t1',
          status: 'running',
          delivery: args.mode === 'queue' ? 'queued' : 'started',
        }
      } else if (name === 't3_thread_read') {
        payload = {
          threadId: args.threadId,
          messages: [
            {
              id: 'm2',
              role: 'assistant',
              text: 'Done from agent',
              position: 2,
              at: '2026-12-20T03:00:00.000Z',
            },
          ],
          nextPosition: 1,
          total: 2,
        }
      } else if (name === 't3_thread_wait') {
        payload = {
          threadId: args.threadId,
          runId: 'run_1',
          status: options.timedOut ? 'running' : 'completed',
          timedOut: Boolean(options.timedOut),
          link: 'https://app.t3.codes/threads/repo/t1',
          ...(options.timedOut ? {} : { output: 'Agent finished the task' }),
        }
      }
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(payload) }],
            structuredContent: payload,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  const toolNames = () =>
    calls
      .filter((call) => call.body.method === 'tools/call')
      .map((call) => call.body.params?.name)
  const toolCalls = (name: string) =>
    calls
      .filter((call) => call.body.method === 'tools/call' && call.body.params?.name === name)
      .map((call) => call.body.params?.arguments ?? {})
  return { fetchImpl, calls, toolNames, toolCalls }
}

function makeService(mock: ReturnType<typeof mockT3>) {
  return createT3ReadService({
    config: { endpoint: 'http://127.0.0.1:3773/mcp', token: TOKEN },
    fetchImpl: mock.fetchImpl,
  })
}

function makeLibrary() {
  return normalizeLibrary({
    version: 15,
    projects: [
      {
        id: 'proj_1',
        key: 'tinytodo',
        title: 'TinyTodo',
        notes: 'private project notes should not be dumped',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    memos: [
      {
        id: 'memo_secret',
        title: 'Secret memo title',
        body: 'secret library body that must never enter a handoff draft',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    tasks: [
      {
        id: 'task_a',
        title: 'Project Data Independence',
        projectId: 'proj_1',
        status: 'open',
        stage: 'todo',
        notes: 'secret task notes that stay behind',
        createdAt: T1,
        updatedAt: T1,
      },
      {
        id: 'task_b',
        title: '修复设置页',
        projectId: 'proj_1',
        status: 'open',
        stage: 'todo',
        createdAt: T1,
        updatedAt: T1,
      },
      {
        id: 'task_c',
        title: '完全无关xyz',
        projectId: 'proj_1',
        status: 'open',
        stage: 'todo',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
  })
}

const app = {} as TinyApp

beforeEach(() => {
  hoisted.library = makeLibrary()
  hoisted.audits = []
})

describe('handoff draft contract', () => {
  it('builds a Task URI with ?view=agent and a concise envelope pointer', () => {
    const task = { id: 'task_a', title: 'Project Data Independence', projectId: 'proj_1' }
    const project = { id: 'proj_1', key: 'tinytodo', title: 'TinyTodo' }
    const draft = buildHandoffDraft({
      task,
      project,
      instruction: '  fix the settings page  ',
      now: new Date('2026-12-20T03:00:00.000Z'),
    })
    expect(draft.taskUri).toBe('tiny-todo://projects/tinytodo/tasks/task_a?view=agent')
    expect(draft.prompt).toContain('Project Data Independence')
    expect(draft.prompt).toContain(draft.taskUri)
    expect(draft.prompt).toContain('Instruction: fix the settings page')
    expect(draft.prompt).toContain('TinyTodo')
    expect(draft.prompt).not.toContain('secret')
    expect(draft.envelope).toEqual({
      version: 1,
      taskUri: draft.taskUri,
      taskId: 'task_a',
      projectId: 'proj_1',
      projectRef: 'tinytodo',
      title: 'Project Data Independence',
      instruction: 'fix the settings page',
      generatedAt: '2026-12-20T03:00:00.000Z',
    })
  })

  it('round-trips the agent view query through URI and hash parsing', () => {
    const route = {
      kind: 'task' as const,
      project: 'tinytodo',
      taskId: 'task_a',
      params: { view: 'agent' },
    }
    const uri = buildTodoRouteUri(route)
    expect(uri).toBe(agentTaskUri('tinytodo', 'task_a'))
    expect(parseTodoRoute(uri)).toEqual(route)
    expect(parseRouteHash(routeHash(route)!)).toEqual(route)
    expect(parseTodoRoute('tiny-todo://projects/tinytodo/board?view=agent')).toEqual({
      kind: 'project',
      project: 'tinytodo',
      tab: 'board',
      params: { view: 'agent' },
    })
    const source = {
      view: { kind: 'project', id: 'proj_1' },
      projectTabs: { proj_1: 'board' },
      selectedTaskId: 'task_a',
      selectedSkillId: null,
      memoId: null,
      focusedProposalId: null,
      detailOpen: true,
      searchQuery: '',
      filter: ALL_TASKS,
      settingsOpen: false,
      settingsSection: null,
      projects: [{ id: 'proj_1', key: 'tinytodo' }],
      tasks: [{ id: 'task_a', projectId: 'proj_1' }],
    }
    expect(deriveTodoRoute({ ...source, agentView: true })).toEqual({
      kind: 'task',
      project: 'tinytodo',
      taskId: 'task_a',
      params: { view: 'agent' },
    })
    expect(deriveTodoRoute(source)).toEqual({
      kind: 'task',
      project: 'tinytodo',
      taskId: 'task_a',
    })
  })

  it('redacts bearer tokens and configured secrets from error/audit text', () => {
    const text = redactSecrets(
      `failed with Bearer abc.def.ghi and ${TOKEN}; token=rawvalue`,
      [TOKEN],
    )
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain('abc.def.ghi')
    expect(text).not.toContain('rawvalue')
    expect(text).toContain('[redacted]')
  })
})

describe('backend handoff target lookup', () => {
  it('returns a single candidate without sending anything', async () => {
    const mock = mockT3()
    const result = await handoffTargets(
      app,
      { taskId: 'task_a', instruction: '请查看进度' },
      { service: makeService(mock) },
    )
    expect(result).toMatchObject({
      ok: true,
      match: 'single',
      thread: { threadId: 't3', title: 'Project Data Independence Issues' },
    })
    expect(result.draft?.taskUri).toBe('tiny-todo://projects/tinytodo/tasks/task_a?view=agent')
    expect(result.draft?.prompt).toContain('请查看进度')
    expect(result.draft?.prompt).not.toContain('secret')
    expect(mock.toolNames()).toEqual(['t3_project_list', 't3_thread_list'])
    expect(mock.toolNames()).not.toContain('t3_thread_send')
    expect(hoisted.audits).toEqual([])
  })

  it('returns multiple candidates without guessing', async () => {
    const mock = mockT3()
    const result = await handoffTargets(
      app,
      { taskId: 'task_b' },
      { service: makeService(mock) },
    )
    expect(result.ok).toBe(true)
    expect(result.match).toBe('multiple')
    expect(result.candidates?.map((candidate) => candidate.threadId).sort()).toEqual(['t1', 't2'])
    expect('thread' in result).toBe(false)
    expect(mock.toolNames()).not.toContain('t3_thread_send')
  })

  it('returns structured no_match / no_task / auth errors', async () => {
    const noMatchMock = mockT3()
    expect(
      await handoffTargets(
        app,
        { taskId: 'task_c' },
        { service: makeService(noMatchMock) },
      ),
    ).toMatchObject({ ok: false, code: 'no_match' })

    expect(
      await handoffTargets(app, { taskId: 'task_missing' }, { service: makeService(noMatchMock) }),
    ).toMatchObject({ ok: false, code: 'no_task' })

    const authMock = mockT3({ failHttp: 401 })
    const auth = await handoffTargets(
      app,
      { taskId: 'task_a' },
      { service: makeService(authMock) },
    )
    expect(auth).toMatchObject({ ok: false, code: 'auth' })
    expect(JSON.stringify(auth)).not.toContain(TOKEN)
  })
})

describe('backend confirmed handoff send', () => {
  it('never touches T3 or audit when cancelled / unconfirmed', async () => {
    const mock = mockT3()
    const service = makeService(mock)
    const cancelled = await sendHandoff(
      app,
      { taskId: 'task_a', threadId: 't3', confirm: false },
      { service },
    )
    expect(cancelled).toMatchObject({ ok: false, code: 'confirmation_required' })
    const silent = await sendHandoff(
      app,
      { taskId: 'task_a', threadId: 't3' },
      { service },
    )
    expect(silent).toMatchObject({ ok: false, code: 'confirmation_required' })
    expect(mock.calls).toHaveLength(0)
    expect(hoisted.audits).toEqual([])
  })

  it('sends the concise draft prompt on confirm and audits operator/target/time without body', async () => {
    const mock = mockT3()
    const service = makeService(mock)
    const result = await sendHandoff(
      app,
      {
        taskId: 'task_a',
        threadId: 't3',
        instruction: 'finish the checklist',
        confirm: true,
      },
      { service },
    )
    expect(result).toMatchObject({
      ok: true,
      receipt: {
        threadId: 't3',
        delivery: 'started',
        messageId: 'msg_1',
        runId: 'run_1',
        link: 'https://app.t3.codes/threads/repo/t1',
      },
    })
    const sends = mock.toolCalls('t3_thread_send')
    expect(sends).toHaveLength(1)
    expect(sends[0]).toMatchObject({
      threadId: 't3',
      mode: 'auto',
    })
    const message = String(sends[0].message ?? '')
    expect(message).toBe(result.draft?.prompt)
    expect(message).toContain('tiny-todo://projects/tinytodo/tasks/task_a?view=agent')
    expect(message).toContain('finish the checklist')
    expect(message).not.toContain('secret library body')
    expect(typeof sends[0].clientRequestId).toBe('string')
    expect(mock.toolNames()).toEqual([
      't3_project_list',
      't3_thread_list',
      't3_thread_send',
    ])
    expect(hoisted.audits).toHaveLength(1)
    const audit = hoisted.audits[0] as Record<string, unknown>
    expect(audit).toMatchObject({
      action: 'assistant.handoff_send',
      source: 'assistant',
      target: 't3',
      result: 'ok',
    })
    expect(typeof audit.at).toBe('string')
    const detail = String(audit.detail)
    expect(detail).toContain('operator=assistant@TestMac')
    expect(detail).toContain('task=task_a')
    expect(detail).toContain('delivery=started')
    expect(detail).not.toContain('finish the checklist')
    expect(detail).not.toContain('Project Data Independence')
    expect(detail).not.toContain(TOKEN)
    expect(JSON.stringify(result)).not.toContain(TOKEN)
  })

  it('refuses a thread that is not a current candidate and records failed audit', async () => {
    const mock = mockT3()
    const result = await sendHandoff(
      app,
      { taskId: 'task_a', threadId: 't1', confirm: true },
      { service: makeService(mock) },
    )
    expect(result).toMatchObject({ ok: false, code: 'no_match' })
    expect(mock.toolNames()).not.toContain('t3_thread_send')
    expect(hoisted.audits).toHaveLength(1)
    expect(hoisted.audits[0]).toMatchObject({
      action: 'assistant.handoff_send',
      source: 'assistant',
      target: 't1',
      result: 'failed',
    })
  })

  it('redacts tokens from failed send results and audit detail', async () => {
    const mock = mockT3({ failTool: 'provider rejected' })
    const result = await sendHandoff(
      app,
      { taskId: 'task_a', threadId: 't3', confirm: true },
      { service: makeService(mock) },
    )
    expect(result.ok).toBe(false)
    expect(JSON.stringify(result)).not.toContain(TOKEN)
    expect(JSON.stringify(result)).toContain('[redacted]')
    expect(JSON.stringify(hoisted.audits)).not.toContain(TOKEN)
  })
})

describe('backend handoff receipt and T3 whitelist', () => {
  it('checks a run receipt and reads latest messages when output is absent', async () => {
    const waitingMock = mockT3({ timedOut: true })
    const waiting = await handoffReceipt(
      app,
      { threadId: 't3', runId: 'run_1', timeoutMs: 999999 },
      { service: makeService(waitingMock) },
    )
    expect(waiting).toMatchObject({
      ok: true,
      receipt: { threadId: 't3', timedOut: true, status: 'running' },
    })
    const waitArgs = waitingMock.toolCalls('t3_thread_wait')[0]
    expect(waitArgs.timeoutMs).toBe(45_000)
    expect(waiting.receipt?.items?.[0]).toMatchObject({
      id: 'm2',
      role: 'assistant',
      text: 'Done from agent',
    })
    expect(waitingMock.toolNames()).toContain('t3_thread_read')

    const doneMock = mockT3()
    const done = await handoffReceipt(
      app,
      { threadId: 't3', runId: 'run_1' },
      { service: makeService(doneMock) },
    )
    expect(done).toMatchObject({
      ok: true,
      receipt: { timedOut: false, output: 'Agent finished the task', status: 'completed' },
    })
    expect(doneMock.toolNames()).not.toContain('t3_thread_read')
  })

  it('only ever calls whitelisted send/read/wait tools from the client wrappers', async () => {
    const mock = mockT3()
    const client = createT3McpClient({
      endpoint: 'http://127.0.0.1:3773/mcp',
      token: TOKEN,
      fetchImpl: mock.fetchImpl,
    })
    expect(await client.sendThread({ threadId: '', message: 'x' })).toMatchObject({
      ok: false,
      code: 'invalid',
    })
    expect(await client.sendThread({ threadId: 't1', message: 'x', mode: 'bad' as never })).toMatchObject({
      ok: false,
      code: 'invalid',
    })
    const read = await client.readThread({ threadId: 't1', view: 'activity', afterPosition: -1 })
    expect(read).toMatchObject({ ok: true, view: 'activity', nextPosition: 1 })
    expect(mock.toolCalls('t3_thread_read')[0]).toMatchObject({
      threadId: 't1',
      view: 'activity',
      afterPosition: -1,
    })
    const waited = await client.waitThread({ threadId: 't1', timeoutMs: 90_000 })
    expect(waited.ok).toBe(true)
    expect(mock.toolCalls('t3_thread_wait')[0].timeoutMs).toBe(45_000)
    const sent = await client.sendThread({ threadId: 't1', message: 'hello', mode: 'queue' })
    expect(sent).toMatchObject({ ok: true, delivery: 'queued' })
    expect(mock.toolNames()).toEqual(['t3_thread_read', 't3_thread_wait', 't3_thread_send'])
  })
})
