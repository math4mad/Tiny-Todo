/**
 * Agent-configuration factories and the starter roster (Stage 10).
 *
 * The roster follows Agent-Academy's HMDD convention: the same role appears
 * several times with *different* models, because heterogeneous instances are
 * what makes divergence useful. Everything here is ordinary library data, so it
 * syncs like tasks do — only the API keys stay local (`.env`).
 */
import {
  createId,
  type AgentModel,
  type AgentProfile,
  type AgentProvider,
  type McpServer,
} from '@/shared/types'
import { nowIso } from './utils'
import { DEFAULT_MCP_SERVERS, DEFAULT_MODELS, DEFAULT_PROVIDERS } from '@/shared/agents'

/** `Owly Bot` → `owly-bot`; empty when there is nothing usable. */
function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * Stage 61 — one vendor can be added several times (home / work / local).
 * Keep ids unique so the second "DeepSeek" never upserts over the first.
 */
export function uniqueProviderId(name: string, existingIds: Iterable<string>): string {
  const base = slugifyName(name) || 'provider'
  const taken = new Set(existingIds)
  if (!taken.has(base)) return base
  let index = 2
  while (taken.has(`${base}-${index}`)) index += 1
  return `${base}-${index}`
}

export function makeAgentProvider(fields: Partial<AgentProvider> & Pick<AgentProvider, 'name'>): AgentProvider {
  const stamp = nowIso()
  const name = fields.name.trim() || 'Provider'
  return {
    kind: 'openai-compatible',
    apiKeyRequired: true,
    builtin: false,
    order: 0,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...fields,
    id:
      fields.id?.trim() ||
      slugifyName(name) ||
      createId('prov'),
    name,
    baseURL: fields.baseURL?.trim() || 'https://api.example.com/v1',
    apiKeyEnv: fields.apiKeyEnv?.trim() || `${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`,
  }
}

export function makeAgentModel(
  fields: Partial<AgentModel> & Pick<AgentModel, 'providerId' | 'providerModelId'>,
): AgentModel {
  const stamp = nowIso()
  const providerModelId = fields.providerModelId.trim()
  return {
    billing: 'free',
    enabled: true,
    builtin: false,
    order: 0,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...fields,
    id: `${fields.providerId}/${providerModelId}`,
    providerId: fields.providerId,
    providerModelId,
    label: fields.label?.trim() || providerModelId,
  }
}

export function makeAgentProfile(
  fields: Partial<AgentProfile> & Pick<AgentProfile, 'name' | 'role' | 'taskType'>,
): AgentProfile {
  const stamp = nowIso()
  return {
    modelId: null,
    systemPrompt: '',
    mcpServerIds: [],
    enabled: true,
    order: 0,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...fields,
    id: fields.id?.trim() || slugifyName(fields.name) || createId('agent'),
    name: fields.name.trim() || 'Agent',
    role: fields.role,
    taskType: fields.taskType,
  }
}

export function makeMcpServer(fields: Partial<McpServer> & Pick<McpServer, 'name' | 'endpoint'>): McpServer {
  const stamp = nowIso()
  return {
    transport: 'http',
    args: [],
    tokenEnv: '',
    builtin: false,
    enabled: true,
    order: 0,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...fields,
    id: fields.id?.trim() || slugifyName(fields.name) || createId('mcp'),
    name: fields.name.trim() || 'MCP',
    endpoint: fields.endpoint.trim(),
  }
}

/** What `agentsSeeded` lays down the first time: providers + models + a roster. */
export function starterAgentConfig(): {
  providers: AgentProvider[]
  models: AgentModel[]
  agents: AgentProfile[]
  mcpServers: McpServer[]
} {
  const role = (
    id: string,
    name: string,
    agentRole: AgentProfile['role'],
    taskType: AgentProfile['taskType'],
    modelId: string | null,
    systemPrompt: string,
  ): AgentProfile =>
    makeAgentProfile({
      id,
      name,
      role: agentRole,
      taskType,
      modelId,
      systemPrompt,
      mcpServerIds: ['todo'],
      order: 0,
    })

  const agents: AgentProfile[] = [
    role(
      'worker-owly',
      'Owly',
      'worker',
      'coding',
      'deepseek/deepseek-chat',
      'You implement the task in the repository. Keep the diff small and typed.',
    ),
    role(
      'worker-falcon',
      'Falcon',
      'worker',
      'coding',
      'openrouter/google/gemma-4-31b-it:free',
      'You implement the same task independently. Prefer explicit types over clever code.',
    ),
    role(
      'reviewer-ernie',
      'Ernie',
      'coding-reviewer',
      'review',
      'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free',
      'You review the diff against the contract. Report findings, never rewrite.',
    ),
    role(
      'fusion-hermes',
      'Hermes',
      'fusion',
      'fusion',
      'openrouter/baidu/ernie-5.5-flash-preview:free',
      'You merge the accepted parts of several attempts into one coherent change.',
    ),
    role(
      'orchestrator-atlas',
      'Atlas',
      'orchestrator',
      'plan',
      'deepseek/deepseek-chat',
      'You split work into typed, verifiable steps and name the agents for each.',
    ),
  ]

  return {
    providers: DEFAULT_PROVIDERS,
    models: DEFAULT_MODELS,
    agents,
    mcpServers: DEFAULT_MCP_SERVERS,
  }
}
