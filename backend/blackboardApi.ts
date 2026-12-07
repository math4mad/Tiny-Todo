/**
 * Stage 18 — 黑板与模型能力对外的标准接口。
 *
 * 这里只做「参数校验 + 调用引擎/网关」的薄层：MCP 工具列表与调用分发都走这里，
 * 前端面板也复用同一个 handler，保证三条入口（MCP、UI、脚本）行为一致。
 */
import type { Blackboard, BlackboardTaskPatch } from './blackboard'
import {
  chatWithProvider,
  PROVIDER_DEFAULTS,
  resolveTarget,
  type GatewayEnv,
  type UnifiedChatRequest,
  type UnifiedMessage,
} from './modelGateway'
import { unloadOllamaModel, type ResourceManager } from './modelResources'
import type { BlackboardModelParams, BlackboardProviderId } from '../src/shared/blackboard'

export interface BlackboardApiDeps {
  blackboard: Blackboard
  resources?: ResourceManager
  env?: GatewayEnv
  fetchImpl?: typeof fetch
  /** Stage 19：Git 私有库同步状态与触发（未配置时为空）。 */
  sync?: { status: () => unknown; syncNow: () => Promise<unknown> }
}

type Args = Record<string, unknown>

const PROVIDERS: BlackboardProviderId[] = ['openrouter', 'ollama', 'omlx']

function providerOf(value: unknown): BlackboardProviderId | null {
  return PROVIDERS.includes(value as BlackboardProviderId) ? (value as BlackboardProviderId) : null
}

function actorOf(value: unknown, fallback = 'agent'): string {
  const text = typeof value === 'string' ? value.trim() : ''
  return text || fallback
}

function paramsOf(value: unknown): BlackboardModelParams | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  const params: BlackboardModelParams = {}
  if (typeof raw.temperature === 'number') params.temperature = raw.temperature
  if (typeof raw.topP === 'number') params.topP = raw.topP
  else if (typeof raw.top_p === 'number') params.topP = raw.top_p
  if (typeof raw.maxTokens === 'number') params.maxTokens = raw.maxTokens
  else if (typeof raw.max_tokens === 'number') params.maxTokens = raw.max_tokens
  if (Array.isArray(raw.stop) && raw.stop.every((item) => typeof item === 'string')) {
    params.stop = raw.stop as string[]
  }
  return Object.keys(params).length ? params : undefined
}

function messagesOf(args: Args): UnifiedMessage[] {
  if (Array.isArray(args.messages)) {
    return args.messages
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => ({
        role:
          item.role === 'system' || item.role === 'assistant'
            ? item.role
            : ('user' as UnifiedMessage['role']),
        content: String(item.content ?? ''),
      }))
  }
  return [{ role: 'user', content: String(args.prompt ?? '') }]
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
    {
      name: 'model_providers',
      title: 'List model providers',
      description:
        'Resolved base URLs and default models for openrouter / ollama / omlx (never returns keys).',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'model_chat',
      title: 'Unified model chat',
      description:
        'One OpenAI-compatible completion against openrouter, ollama or omlx. Local providers go through the concurrency + memory guard.',
      inputSchema: {
        type: 'object',
        properties: {
          provider: { type: 'string', enum: PROVIDERS },
          prompt: { type: 'string' },
          messages: {
            type: 'array',
            items: {
              type: 'object',
              properties: { role: { type: 'string' }, content: { type: 'string' } },
            },
          },
          model: { type: 'string' },
          baseURL: { type: 'string' },
          apiKey: { type: 'string' },
          params: {
            type: 'object',
            properties: {
              temperature: { type: 'number' },
              topP: { type: 'number' },
              maxTokens: { type: 'number' },
              stop: { type: 'array', items: { type: 'string' } },
            },
          },
        },
        required: ['provider'],
      },
    },
    {
      name: 'model_resource_status',
      title: 'Local model resource status',
      description: 'Memory level, active/queued slots and loaded local models.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'sync_status',
      title: 'Git sync status',
      description: 'Report Git sync configuration, last run and last error.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'sync_now',
      title: 'Sync now',
      description: 'Pull the private Git sync repo, merge by updatedAt, commit and push.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'model_unload',
      title: 'Unload a local model',
      description: 'Unload a model from ollama (keep_alive: 0) and drop it from the loaded set.',
      inputSchema: {
        type: 'object',
        properties: { model: { type: 'string' } },
        required: ['model'],
      },
    },
  ]
}

/** 返回一个 (tool, args) => result 的 handler，供 MCP 与 UI 共用。 */
export function createBlackboardHandler(
  deps: BlackboardApiDeps,
): (tool: string, args: Args) => Promise<unknown> {
  const { blackboard, resources } = deps
  const env = deps.env ?? {}
  const localProviders = new Set<BlackboardProviderId>(['ollama', 'omlx'])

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
          resources: resources?.status() ?? null,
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
      case 'model_providers': {
        return {
          ok: true,
          providers: PROVIDERS.map((provider) => {
            const target = resolveTarget(provider, env)
            return {
              provider,
              baseURL: target.baseURL,
              model: target.model,
              requiresKey: provider === 'openrouter',
              hasKey: Boolean(target.apiKey),
              defaults: PROVIDER_DEFAULTS[provider],
            }
          }),
        }
      }
      case 'model_chat': {
        const provider = providerOf(args.provider)
        if (!provider) throw new Error('provider must be openrouter, ollama or omlx')
        const target = resolveTarget(provider, env, {
          model: typeof args.model === 'string' ? args.model : undefined,
          baseURL: typeof args.baseURL === 'string' ? args.baseURL : undefined,
          apiKey: typeof args.apiKey === 'string' ? args.apiKey : undefined,
        })
        const request: UnifiedChatRequest = {
          messages: messagesOf(args),
          params: paramsOf(args.params),
        }
        const exec = () => chatWithProvider(target, request, deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : undefined)
        // 本地模型统一走并发 + 内存保护；远端 provider 不限。
        const response =
          resources && localProviders.has(provider) ? await resources.run(target.model, exec) : await exec()
        return {
          ...response,
          target: { provider, baseURL: target.baseURL, model: target.model },
          resource: resources?.status() ?? null,
        }
      }
      case 'sync_status':
        return deps.sync
          ? { ok: true, status: deps.sync.status() }
          : { ok: false, error: 'Git sync is not configured (set TODO_GIT_SYNC_DIR)' }
      case 'sync_now':
        if (!deps.sync) throw new Error('Git sync is not configured (set TODO_GIT_SYNC_DIR)')
        return deps.sync.syncNow()
      case 'model_resource_status':
        return { ok: true, status: resources?.status() ?? null }
      case 'model_unload': {
        const model = String(args.model ?? '')
        if (!model) throw new Error('model is required')
        resources?.markUnloaded(model)
        const baseURL = resolveTarget('ollama', env).baseURL
        const unloaded = await unloadOllamaModel(baseURL, model, deps.fetchImpl)
        return { ok: unloaded, model, status: resources?.status() ?? null }
      }
      default:
        throw new Error(`Unknown blackboard tool: ${tool}`)
    }
  }
}
