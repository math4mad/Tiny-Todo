/**
 * Stage 18 — 黑板与模型能力对外的标准接口。
 *
 * 这里只做「参数校验 + 调用引擎/网关」的薄层：MCP 工具列表与调用分发都走这里，
 * 前端面板也复用同一个 handler，保证三条入口（MCP、UI、脚本）行为一致。
 */
import type { Blackboard, BlackboardTaskPatch } from './blackboard'

export interface BlackboardApiDeps {
  blackboard: Blackboard
}

type Args = Record<string, unknown>

function actorOf(value: unknown, fallback = 'agent'): string {
  const text = typeof value === 'string' ? value.trim() : ''
  return text || fallback
}

export interface ToolDefinition {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
}

/** 黑板的 MCP/工具定义；mcp.ts 直接展开进 TOOLS。 */
export function blackboardTools(): ToolDefinition[] {
  return [
    {
      name: 'blackboard_read',
      title: 'Read a blackboard entry',
      description: 'Read one shared state entry (key, value, version, writer).',
      inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] },
    },
    {
      name: 'blackboard_list',
      title: 'List blackboard entries',
      description: 'List shared state entries, optionally filtered by key prefix.',
      inputSchema: { type: 'object', properties: { prefix: { type: 'string' } } },
    },
    {
      name: 'blackboard_write',
      title: 'Write a blackboard entry',
      description:
        'Write shared state. Pass expectedVersion for optimistic concurrency; on mismatch the conflict policy (reject / last-write-wins / merge) applies.',
      inputSchema: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          value: {},
          actor: { type: 'string', description: 'Agent name writing this entry' },
          expectedVersion: { type: 'number' },
          tags: { type: 'array', items: { type: 'string' } },
        },
        required: ['key'],
      },
    },
    {
      name: 'blackboard_snapshot',
      title: 'Snapshot the blackboard',
      description:
        'Full state plus events after an optional cursor. Use the returned cursor for incremental polling.',
      inputSchema: { type: 'object', properties: { cursor: { type: 'number' } } },
    },
    {
      name: 'blackboard_publish_task',
      title: 'Publish a coordination task',
      description: 'Publish a task other agents can claim; emits task.published.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          payload: {},
          priority: { type: 'number' },
          actor: { type: 'string' },
        },
        required: ['title'],
      },
    },
    {
      name: 'blackboard_claim_task',
      title: 'Claim a coordination task',
      description: 'Atomically claim an open task for an agent. A task can only be claimed once.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, agent: { type: 'string' } },
        required: ['id', 'agent'],
      },
    },
    {
      name: 'blackboard_progress',
      title: 'Report task progress',
      description: 'Update a task progress (0–100) and optionally patch its payload.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          progress: { type: 'number' },
          actor: { type: 'string' },
          patch: {},
        },
        required: ['id', 'progress'],
      },
    },
    {
      name: 'blackboard_complete_task',
      title: 'Complete a task',
      description: 'Mark a coordination task done and store its result.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, result: {}, actor: { type: 'string' } },
        required: ['id'],
      },
    },
    {
      name: 'blackboard_fail_task',
      title: 'Fail a task',
      description: 'Mark a coordination task failed with an error message.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, error: { type: 'string' }, actor: { type: 'string' } },
        required: ['id'],
      },
    },
    {
      name: 'blackboard_aggregate',
      title: 'Aggregate results',
      description: 'Summarise task status, progress and results (optionally a subset of ids).',
      inputSchema: {
        type: 'object',
        properties: { ids: { type: 'array', items: { type: 'string' } } },
      },
    },
    {
      name: 'blackboard_lifecycle',
      title: 'Blackboard lifecycle',
      description: 'open / close / reset the blackboard.',
      inputSchema: {
        type: 'object',
        properties: { action: { type: 'string', enum: ['open', 'close', 'reset'] } },
        required: ['action'],
      },
    },
  ]
}

/** 返回一个 (tool, args) => result 的 handler，供 MCP 与 UI 共用。 */
export function createBlackboardHandler(
  deps: BlackboardApiDeps,
): (tool: string, args: Args) => Promise<unknown> {
  const { blackboard } = deps

  return async (tool, args) => {
    switch (tool) {
      case 'blackboard_read': {
        const key = String(args.key ?? '')
        if (!key) throw new Error('key is required')
        return { ok: true, entry: blackboard.read(key) }
      }
      case 'blackboard_list':
        return { ok: true, entries: blackboard.listEntries(String(args.prefix ?? '')) }
      case 'blackboard_write': {
        const key = String(args.key ?? '')
        if (!key) throw new Error('key is required')
        const expectedVersion =
          typeof args.expectedVersion === 'number' ? args.expectedVersion : undefined
        const tags = Array.isArray(args.tags)
          ? args.tags.filter((item): item is string => typeof item === 'string')
          : undefined
        return blackboard.write(key, args.value, actorOf(args.actor), { expectedVersion, tags })
      }
      case 'blackboard_snapshot':
        return {
          ok: true,
          snapshot: blackboard.snapshot(Number(args.cursor) || 0),
        }
      case 'blackboard_publish_task': {
        const title = String(args.title ?? '').trim()
        if (!title) throw new Error('title is required')
        const task = blackboard.publishTask(
          {
            title,
            payload: args.payload,
            priority: typeof args.priority === 'number' ? args.priority : undefined,
          },
          actorOf(args.actor),
        )
        return { ok: Boolean(task), task }
      }
      case 'blackboard_claim_task': {
        const id = String(args.id ?? '')
        if (!id) throw new Error('id is required')
        return blackboard.claimTask(id, actorOf(args.agent, 'agent'))
      }
      case 'blackboard_progress': {
        const id = String(args.id ?? '')
        if (!id) throw new Error('id is required')
        const patch =
          args.patch && typeof args.patch === 'object'
            ? (args.patch as BlackboardTaskPatch)
            : undefined
        return blackboard.updateProgress(id, Number(args.progress) || 0, actorOf(args.actor), patch)
      }
      case 'blackboard_complete_task': {
        const id = String(args.id ?? '')
        if (!id) throw new Error('id is required')
        return blackboard.completeTask(id, args.result, actorOf(args.actor))
      }
      case 'blackboard_fail_task': {
        const id = String(args.id ?? '')
        if (!id) throw new Error('id is required')
        return blackboard.failTask(id, String(args.error ?? 'failed'), actorOf(args.actor))
      }
      case 'blackboard_aggregate': {
        const ids = Array.isArray(args.ids)
          ? args.ids.filter((item): item is string => typeof item === 'string')
          : undefined
        return { ok: true, aggregate: blackboard.aggregate(ids) }
      }
      case 'blackboard_lifecycle': {
        const action = String(args.action ?? '')
        if (action === 'open') blackboard.open()
        else if (action === 'close') blackboard.close()
        else if (action === 'reset') blackboard.reset()
        else throw new Error('action must be open, close or reset')
        return { ok: true, opened: blackboard.opened }
      }
      default:
        throw new Error(`Unknown blackboard tool: ${tool}`)
    }
  }
}
