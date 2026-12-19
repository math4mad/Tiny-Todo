import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  buildMcpCapabilities,
  normalizeMcpToolPolicy,
  type McpToolPolicy,
} from '../src/shared/mcpTools'
import { effectiveToolDefinitions, TODO_TOOL_DEFINITIONS } from '../backend/mcp/dispatch'
import { handleCapabilities } from '../backend/mcp/tools/capabilities'
import { createMcpServer } from '../backend/mcp'
import {
  getMcpToolPolicy,
  mcpToolCounts,
  saveMcpToolPolicy,
  loadMcpToolPolicy,
} from '../backend/mcpPolicy'
import { buildMcpToolPolicySnapshot } from '../src/shared/mcpTools'
import type { McpOptions, McpStore, ToolCallContext } from '../backend/mcp/types'

const T1 = '2026-12-18T09:00:00.000Z'

function makeOptions(
  library = normalizeLibrary({}),
  policy: McpToolPolicy = normalizeMcpToolPolicy({}),
): { options: McpOptions; setPolicy: (next: McpToolPolicy) => void; writes: () => number } {
  let current = policy
  let writes = 0
  const store: McpStore = {
    read: async () => library,
    write: async (mutate) => {
      writes += 1
      return mutate(library)
    },
  }
  const options: McpOptions = {
    store,
    token: 'test-token',
    apiToken: 'api-token',
    port: 0,
    version: '9.9.9',
    toolPolicy: () => current,
    health: async () =>
      ({
        ok: true,
        name: 'todo',
        role: 'mcp',
        version: '9.9.9',
        schema: 17,
        protocol: '2025-06-18',
        startedAt: T1,
        uptimeMs: 0,
        database: { path: null, sizeBytes: 0, rows: {} },
        peer: { url: null, port: null, peers: 0, lastAt: null, lastOk: null },
        mcp: { enabled: true, running: true, port: 0, tools: { total: 63, enabled: 63, families: 11 } },
        seats: { sessions: 0, active: 0 },
        tasks: { open: 0, doing: 0, running: 0 },
        queue: { writes: 0 },
        logs: [],
      }) as never,
  }
  return {
    options,
    setPolicy: (next) => {
      current = next
    },
    writes: () => writes,
  }
}

describe('effectiveToolDefinitions', () => {
  it('returns all 63 tools with standard annotations and descriptions', () => {
    const tools = effectiveToolDefinitions(undefined)
    expect(tools).toHaveLength(63)
    const create = tools.find((tool) => tool.name === 'create_task')!
    expect(create.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    })
    const deleteTask = tools.find((tool) => tool.name === 'delete_task')!
    expect(deleteTask.annotations.destructiveHint).toBe(true)
    const capabilities = tools.find((tool) => tool.name === 'capabilities')!
    expect(capabilities.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    expect(tools.find((tool) => tool.name === 'fetch_link_content')!.annotations.openWorldHint).toBe(
      true,
    )
  })

  it('filters disabled tools, rewrites descriptions and keeps capabilities', () => {
    const tools = effectiveToolDefinitions({
      families: { links: false },
      tools: { list_tasks: true, capabilities: false },
      descriptions: { list_tasks: 'Custom list description' },
    })
    expect(tools.some((tool) => tool.name === 'list_links')).toBe(false)
    expect(tools.some((tool) => tool.name === 'capabilities')).toBe(true)
    const listTasks = tools.find((tool) => tool.name === 'list_tasks')!
    expect(listTasks.description).toBe('Custom list description')
    expect(listTasks.title).toBe('List to-dos')
    expect(Object.keys(listTasks.inputSchema.properties ?? {})).toContain('view')
  })
})

describe('handleCapabilities', () => {
  it('returns the compact report without writing and ignores other tool names', async () => {
    let writes = 0
    const store: McpStore = {
      read: async () => normalizeLibrary({}),
      write: async (mutate) => {
        writes += 1
        return mutate(normalizeLibrary({}))
      },
    }
    const ctx: ToolCallContext = {
      name: 'capabilities',
      args: {},
      library: normalizeLibrary({}),
      stamp: T1,
      store,
      options: makeOptions().options,
      log: () => {},
    }
    expect(await handleCapabilities({ ...ctx, name: 'list_tasks' })).toBeNull()
    const result = await handleCapabilities(ctx)
    const content = (result as { content: { text: string }[] }).content
    const report = JSON.parse(content[0].text) as ReturnType<typeof buildMcpCapabilities>
    expect(report.server).toEqual({ name: 'todo', version: '9.9.9', schema: 17, protocol: '2025-06-18' })
    expect(report.policy).toMatchObject({ totalTools: 63, enabledTools: 63, disabledTools: 0 })
    expect(report.longTask).toEqual({ convention: 'finished:false + waitSec', supported: false })
    expect(report.families).toHaveLength(11)
    expect(report.alwaysEnabled).toContainEqual({ name: 'capabilities', access: 'read' })
    expect(writes).toBe(0)
  })
})

describe('MCP protocol layer governance', () => {
  it('applies policy to initialize, tools/list and tools/call without a restart', async () => {
    const savedTjs = (globalThis as { tjs?: unknown }).tjs
    let handler: ((request: Request) => Promise<Response>) | null = null
    ;(globalThis as { tjs?: unknown }).tjs = {
      serve: (input: { fetch: (request: Request) => Promise<Response> }) => {
        handler = input.fetch
        return { port: 4242, close: async () => {} }
      },
    }
    try {
      const { options, setPolicy, writes } = makeOptions()
      const handle = await createMcpServer(options).start()
      const rpc = async (method: string, params: Record<string, unknown> = {}) => {
        const response = await handler!(
          new Request(handle.url, {
            method: 'POST',
            headers: {
              Authorization: 'Bearer test-token',
              'content-type': 'application/json',
            },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          }),
        )
        return (await response.json()) as {
          result?: Record<string, unknown>
          error?: { message?: string }
        }
      }

      const init = await rpc('initialize', { protocolVersion: '2025-06-18' })
      expect(String(init.result?.instructions)).toContain('tasks, projects, proposals, consultations, memos, skills, links, seats, runs, comments, blackboard')

      const listAll = await rpc('tools/list')
      const allTools = listAll.result?.tools as { name: string; annotations?: unknown }[]
      expect(allTools).toHaveLength(63)
      expect(allTools.find((tool) => tool.name === 'capabilities')).toBeTruthy()
      expect(allTools.every((tool) => tool.annotations && typeof tool.annotations === 'object')).toBe(
        true,
      )

      setPolicy(
        normalizeMcpToolPolicy({
          families: { links: false },
          tools: { delete_task: false },
          descriptions: { list_tasks: 'Custom list description' },
        }),
      )

      const listFiltered = await rpc('tools/list')
      const filtered = listFiltered.result?.tools as
        | { name: string; description: string }[]
        | undefined
      const names = (filtered ?? []).map((tool) => tool.name)
      expect(names).toContain('capabilities')
      expect(names).toContain('list_tasks')
      expect(names).not.toContain('list_links')
      expect(names).not.toContain('delete_task')
      expect(filtered?.find((tool) => tool.name === 'list_tasks')?.description).toBe(
        'Custom list description',
      )

      const initFiltered = await rpc('initialize', { protocolVersion: '2025-06-18' })
      const instructions = String(initFiltered.result?.instructions)
      expect(instructions).toContain('Currently enabled tool families: tasks, projects, proposals, consultations, memos, skills, seats, runs, comments, blackboard.')
      expect(instructions).not.toContain('links')

      const contentText = (result?: Record<string, unknown>): string => {
        const content = result?.content as { text?: string }[] | undefined
        return content?.[0]?.text ?? ''
      }
      const blocked = await rpc('tools/call', { name: 'list_links', arguments: {} })
      expect(blocked.result?.isError).toBe(true)
      expect(contentText(blocked.result)).toContain(
        'Tool "list_links" is disabled in Settings → MCP → MCP tools',
      )
      const blockedSingle = await rpc('tools/call', { name: 'delete_task', arguments: {} })
      expect(blockedSingle.result?.isError).toBe(true)
      expect(contentText(blockedSingle.result)).toContain('Tool "delete_task" is disabled')
      const unknown = await rpc('tools/call', { name: 'not_a_tool', arguments: {} })
      expect(unknown.result?.isError).toBe(true)
      expect(contentText(unknown.result)).toContain('Unknown tool')

      const caps = await rpc('tools/call', { name: 'capabilities', arguments: {} })
      expect(caps.result?.isError).toBeUndefined()
      const report = JSON.parse(contentText(caps.result)) as ReturnType<typeof buildMcpCapabilities>
      expect(report.policy.totalTools).toBe(63)
      expect(report.policy.enabledTools).toBeLessThan(63)
      expect(report.policy.overriddenDescriptions).toBe(1)
      expect(report.families.find((family) => family.id === 'links')?.enabled).toBe(false)
      expect(writes()).toBe(0)
    } finally {
      ;(globalThis as { tjs?: unknown }).tjs = savedTjs
    }
  })
})

describe('MCP policy store and settings snapshot', () => {
  it('stores the policy locally, updates counts and builds the settings snapshot', async () => {
    const values = new Map<string, unknown>()
    const store = {
      get: async (key: string) => values.get(key),
      set: async (key: string, value: unknown) => {
        values.set(key, value)
        return value
      },
    }

    const saved = await saveMcpToolPolicy(store, {
      families: { links: false },
      tools: { delete_task: false },
      descriptions: { list_tasks: 'Mine' },
    })
    expect(saved.families.links).toBe(false)
    expect(values.get('mcp.toolPolicy')).toEqual(saved)
    expect(getMcpToolPolicy()).toEqual(saved)
    const linkCount = effectiveToolDefinitions().filter((tool) => tool.name.includes('link')).length
    expect(mcpToolCounts()).toEqual({
      total: 63,
      enabled: 63 - linkCount - 1,
      families: 11,
    })

    const snapshot = buildMcpToolPolicySnapshot(getMcpToolPolicy(), TODO_TOOL_DEFINITIONS)
    expect(snapshot.policy.families.links).toBe(false)
    expect(snapshot.families).toHaveLength(11)
    expect(snapshot.metaTools).toEqual([
      expect.objectContaining({ name: 'capabilities', canDisable: false, enabled: true }),
    ])
    expect(snapshot.counts).toMatchObject({ total: 63, families: 11, overriddenDescriptions: 1 })
    expect(
      snapshot.families
        .find((family) => family.id === 'tasks')
        ?.tools.find((tool) => tool.name === 'list_tasks')?.description,
    ).toBe('Mine')
    expect(snapshot.families.find((family) => family.id === 'memos')?.tools).toHaveLength(5)

    const reset = await saveMcpToolPolicy(store, { families: {}, tools: {}, descriptions: {} })
    expect(reset).toEqual({ families: {}, tools: {}, descriptions: {} })
    expect(mcpToolCounts()).toEqual({ total: 63, enabled: 63, families: 11 })

    values.set('mcp.toolPolicy', 'corrupted')
    await loadMcpToolPolicy(store)
    expect(getMcpToolPolicy()).toEqual({ families: {}, tools: {}, descriptions: {} })
  })
})
