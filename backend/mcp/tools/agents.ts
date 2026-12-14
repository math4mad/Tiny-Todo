/** MCP tool domain: agents. */
import { isTaskAllowedForBilling, isTaskAllowedForRole } from '../../../src/shared/types'
import { normalizeRunVerification } from '../../../src/shared/library'
import { text } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

export const agentsTools = [
  {
    name: 'list_agents',
    title: 'List configured agents',
    description:
      'The agent roster from the Agent Academy: role, task type, bound model, MCP servers it may call, and whether the binding is callable (code + hint when it is not).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'provider_status',
    title: 'Provider key status',
    description:
      'Configured providers with their OpenAI-compatible endpoint and whether an API key for them exists on this machine. Keys themselves are never returned.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'test_agent',
    title: 'Test an agent binding',
    description:
      'Send one tiny completion through the agent\'s model, using its provider key from .env. Proves endpoint + key + model id together, without spending on a real task.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'agent id from list_agents' } },
      required: ['id'],
    },
  },
  {
    name: 'dispatch_agent',
    title: 'Dispatch work to agents',
    description:
      'Run one or more configured agents on a prompt, in parallel. Select by `agentIds`, or by `role` / `taskType` (e.g. role=worker for the two heterogeneous workers). Bindings are validated first: a paid model is refused for coding/test, a missing model or key is reported on the run instead of silently failing.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What the agents should do' },
        agentIds: { type: 'array', items: { type: 'string' } },
        role: { type: 'string', description: 'worker | coding-reviewer | fusion | orchestrator …' },
        taskType: { type: 'string' },
        taskId: { type: 'string', description: 'to-do whose context is handed to the agents' },
        projectId: { type: 'string' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'list_runs',
    title: 'List agent runs',
    description: 'Dispatch history: agent, model, status, duration, error code and output.',
    inputSchema: {
      type: 'object',
      properties: {
        agentId: { type: 'string' },
        taskId: { type: 'string' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'get_run',
    title: 'Read one agent run',
    description: 'Full prompt, output and error of a single run.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
  {
    name: 'record_verification',
    title: 'Record run evidence',
    description:
      'Attach verification evidence to a run: the commands you ran, their exit codes, test counts and diff stats. Metadata only — no output bodies. Pass `runId`, or `taskId` to attach to that card\'s latest run. This is what the review panel shows instead of your self-report.',
    inputSchema: {
      type: 'object',
      properties: {
        runId: { type: 'string' },
        taskId: { type: 'string', description: 'attach to this card\'s latest run' },
        commands: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              command: { type: 'string' },
              exitCode: { type: ['number', 'null'] },
              summary: { type: 'string', description: 'one line, e.g. "12 passed"' },
            },
            required: ['command'],
          },
        },
        tests: {
          type: 'object',
          properties: {
            total: { type: 'number' },
            passed: { type: 'number' },
            failed: { type: 'number' },
            summary: { type: 'string' },
          },
        },
        diff: {
          type: 'object',
          properties: {
            files: { type: 'number' },
            insertions: { type: 'number' },
            deletions: { type: 'number' },
          },
        },
      },
    },
  },
  {
    name: 'list_mcp_servers',
    title: 'List MCP servers',
    description:
      'Global MCP servers agents may call (the app\'s own server plus any added by hand), with transport, endpoint and the token variable name.',
    inputSchema: { type: 'object', properties: {} },
  },
]

/** Dispatch the agents tools; returns null when `name` belongs to another domain. */
export async function handleAgents(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, options, library, stamp, store } = ctx
  switch (name) {
    case 'list_agents': {
      const modelById = new Map(
        library.agentModels.filter((model) => !model.deletedAt).map((model) => [model.id, model]),
      )
      const providerById = new Map(
        library.agentProviders
          .filter((provider) => !provider.deletedAt)
          .map((provider) => [provider.id, provider]),
      )
      const serverById = new Map(
        library.mcpServers.filter((server) => !server.deletedAt).map((server) => [server.id, server]),
      )
      const agents = library.agents
        .filter((agent) => !agent.deletedAt)
        .map((agent) => {
          const model = agent.modelId ? (modelById.get(agent.modelId) ?? null) : null
          const provider = model ? (providerById.get(model.providerId) ?? null) : null
          let error: string | null = null
          if (!isTaskAllowedForRole(agent.role, agent.taskType)) error = 'ROLE_TASK_NOT_ALLOWED'
          else if (!model) error = 'NO_MODEL_BOUND'
          else if (!model.enabled) error = 'MODEL_DISABLED'
          else if (!provider) error = 'PROVIDER_MISSING'
          else if (
            !isTaskAllowedForBilling(model.billing, agent.taskType, library.billingPolicy ?? 'any')
          )
            error = 'PAID_MODEL_NOT_ALLOWED_FOR_TASK'
          return {
            id: agent.id,
            name: agent.name,
            role: agent.role,
            taskType: agent.taskType,
            enabled: agent.enabled,
            model: model ? { id: model.id, billing: model.billing, provider: provider?.name ?? null } : null,
            mcpServers: agent.mcpServerIds
              .map((id) => serverById.get(id))
              .filter((server): server is NonNullable<typeof server> => Boolean(server))
              .map((server) => ({ id: server.id, name: server.name, transport: server.transport })),
            ready: agent.enabled && error === null,
            error,
            systemPrompt: agent.systemPrompt,
          }
        })
      return text({ count: agents.length, agents })
    }

    case 'provider_status': {
      const providers = library.agentProviders.filter((provider) => !provider.deletedAt)
      const keys = options.providerKeys ? await options.providerKeys() : []
      const byId = new Map(keys.map((status) => [status.id, status]))
      return text({
        count: providers.length,
        providers: providers.map((provider) => {
          const status = byId.get(provider.id)
          return {
            id: provider.id,
            name: provider.name,
            baseURL: provider.baseURL,
            apiKeyEnv: provider.apiKeyEnv,
            apiKeyRequired: provider.apiKeyRequired,
            // present: an actual key was found (or none is needed)
            keyPresent: status ? status.present : null,
            keyEnvFound: status?.matchedEnv ?? null,
          }
        }),
      })
    }

    case 'test_agent': {
      const id = String(args.id ?? '')
      if (!id) throw new RpcToolError('id is required')
      if (!options.testAgent) throw new RpcToolError('model probing is unavailable')
      return text({ id, ...(await options.testAgent(id)) })
    }

    case 'dispatch_agent': {
      const prompt = String(args.prompt ?? '').trim()
      if (!prompt) throw new RpcToolError('prompt is required')
      if (!options.dispatch) throw new RpcToolError('dispatch is unavailable')
      const result = await options.dispatch({
        prompt,
        agentIds: Array.isArray(args.agentIds) ? args.agentIds.map((id) => String(id)) : undefined,
        role: typeof args.role === 'string' ? args.role : undefined,
        taskType: typeof args.taskType === 'string' ? args.taskType : undefined,
        taskId: typeof args.taskId === 'string' ? args.taskId : null,
        projectId: typeof args.projectId === 'string' ? args.projectId : null,
      })
      const runs = (result.runs as {
        id: string
        agentName: string
        status: string
        errorCode: string | null
        durationMs: number
        output: string
      }[]).map((run) => ({
        id: run.id,
        agent: run.agentName,
        status: run.status,
        errorCode: run.errorCode,
        durationMs: run.durationMs,
        output: run.output.slice(0, 2000),
      }))
      return text({ count: runs.length, skipped: result.skipped, runs })
    }

    case 'list_runs': {
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 100)
      const runs = library.agentRuns
        .filter((run) => !run.deletedAt)
        .filter((run) => (args.agentId ? run.agentId === String(args.agentId) : true))
        .filter((run) => (args.taskId ? run.taskId === String(args.taskId) : true))
        .slice(0, limit)
        .map((run) => ({
          id: run.id,
          agent: run.agentName,
          model: run.modelId,
          billing: run.billing,
          status: run.status,
          errorCode: run.errorCode,
          durationMs: run.durationMs,
          startedAt: run.startedAt,
          taskId: run.taskId,
          verification: run.verification,
          output: run.output.slice(0, 500),
        }))
      return text({ count: runs.length, runs })
    }

    case 'get_run': {
      const id = String(args.id ?? '')
      const run = library.agentRuns.find((item) => item.id === id && !item.deletedAt)
      if (!run) throw new RpcToolError(`No run with id ${id}`)
      return text({ run })
    }

    case 'record_verification': {
      const runId = typeof args.runId === 'string' ? args.runId.trim() : ''
      const taskId = typeof args.taskId === 'string' ? args.taskId.trim() : ''
      if (!runId && !taskId) throw new RpcToolError('runId or taskId is required')
      const target = library.agentRuns
        .filter((run) => !run.deletedAt)
        .filter((run) => (runId ? run.id === runId : run.taskId === taskId))
        .reduce<(typeof library.agentRuns)[number] | null>(
          (latest, run) => (!latest || run.startedAt > latest.startedAt ? run : latest),
          null,
        )
      if (!target) {
        throw new RpcToolError(runId ? `No run with id ${runId}` : `No run for task ${taskId}`)
      }
      // 证据只收元数据：命令、退出码、测试计数、改动统计，正文一律丢弃。
      const verification = normalizeRunVerification({ ...args, source: 'agent', recordedAt: stamp })
      if (!verification) throw new RpcToolError('nothing to record: pass commands, tests or diff')
      const d = verification.diff
      const empty =
        verification.commands.length === 0 &&
        verification.tests === null &&
        (!d || (d.files === 0 && d.insertions === 0 && d.deletions === 0))
      if (empty) throw new RpcToolError('nothing to record: pass commands, tests or diff')

      await store.write((lib) => ({
        ...lib,
        agentRuns: lib.agentRuns.map((run) =>
          run.id === target.id ? { ...run, verification, updatedAt: stamp } : run,
        ),
      }))
      return text({ ok: true, runId: target.id, verification })
    }

    case 'list_mcp_servers': {
      const servers = library.mcpServers.filter((server) => !server.deletedAt)
      return text({
        count: servers.length,
        servers: servers.map((server) => ({
          id: server.id,
          name: server.name,
          transport: server.transport,
          endpoint: server.endpoint,
          args: server.args,
          tokenEnv: server.tokenEnv,
          builtin: server.builtin,
          enabled: server.enabled,
        })),
      })
    }

    default:
      return null
  }
}
