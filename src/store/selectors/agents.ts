/**
 * Agent-configuration selectors (Stage 10).
 *
 * The domain rules come straight from Agent-Academy, so a bad binding is caught
 * while it is being configured instead of at dispatch time:
 *
 *   ROLE_TASK_NOT_ALLOWED      role may not run that task type
 *   PAID_MODEL_NOT_ALLOWED     a paid model may only plan / decide / review
 *   NO_MODEL_BOUND             nothing to call
 *   MODEL_DISABLED             the model exists but is switched off
 *   PROVIDER_MISSING           the model's provider is gone
 *
 * These are the same codes the MCP dispatch path uses, so an agent run in Todo
 * and an agent run by an external client fail the same way.
 */
import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from '../index'
import type {
  AgentModel,
  AgentProfile,
  AgentProvider,
  AgentTaskType,
  Billing,
  BillingPolicy,
  McpServer,
} from '@/shared/types'
import { PAID_TASK_TYPES, isTaskAllowedForBilling, isTaskAllowedForRole } from '@/shared/types'
import type { AgentRun } from '@/shared/types'
import {
  selectAgentModels,
  selectAgentProviders,
  selectAgentRuns,
  selectAgents,
  selectMcpServers,
} from './entities'

export type AgentConfigError =
  | 'NO_MODEL_BOUND'
  | 'MODEL_DISABLED'
  | 'PROVIDER_MISSING'
  | 'PAID_MODEL_NOT_ALLOWED_FOR_TASK'
  | 'ROLE_TASK_NOT_ALLOWED'

/** One model plus the provider row it belongs to (null when it is orphaned). */
export interface ModelRow {
  model: AgentModel
  provider: AgentProvider | null
}

export interface ProviderRow {
  provider: AgentProvider
  models: AgentModel[]
  free: number
  paid: number
}

export const selectAgentProviderMap = createSelector([selectAgentProviders], (providers) => {
  const map = new Map<string, AgentProvider>()
  for (const provider of providers) map.set(provider.id, provider)
  return map
})

export const selectAgentModelMap = createSelector([selectAgentModels], (models) => {
  const map = new Map<string, AgentModel>()
  for (const model of models) map.set(model.id, model)
  return map
})

export const selectMcpServerMap = createSelector([selectMcpServers], (servers) => {
  const map = new Map<string, McpServer>()
  for (const server of servers) map.set(server.id, server)
  return map
})

/** Providers with their models, for the panel's provider section. */
export const selectProviderRows = createSelector(
  [selectAgentProviders, selectAgentModels],
  (providers, models): ProviderRow[] =>
    providers.map((provider) => {
      const own = models.filter((model) => model.providerId === provider.id)
      return {
        provider,
        models: own,
        free: own.filter((model) => model.billing === 'free').length,
        paid: own.filter((model) => model.billing === 'paid').length,
      }
    }),
)

/** Flat model rows with their provider, for pickers and the model table. */
export const selectModelRows = createSelector(
  [selectAgentModels, selectAgentProviderMap],
  (models, providerMap): ModelRow[] =>
    models.map((model) => ({ model, provider: providerMap.get(model.providerId) ?? null })),
)

/** Models usable for a billing tier: paid work only sees paid models and vice versa stays free-first. */
export const selectModelsForBilling = createSelector(
  [selectModelRows, (_state: RootState, billing: Billing | 'any') => billing],
  (rows, billing): ModelRow[] =>
    billing === 'any' ? rows : rows.filter((row) => row.model.billing === billing),
)

/** Task types a role may be bound to (the ROLE_TASK_CONSTRAINTS matrix). */
export function taskTypesForRole(role: AgentProfile['role']): AgentTaskType[] {
  const all: AgentTaskType[] = ['coding', 'test', 'plan', 'decision', 'review', 'fusion']
  return all.filter((taskType) => isTaskAllowedForRole(role, taskType))
}

/** Why this binding would fail at dispatch — `null` means it is callable. */
export function agentConfigError(
  agent: Pick<AgentProfile, 'role' | 'taskType' | 'modelId' | 'enabled'>,
  modelMap: Map<string, AgentModel>,
  providerMap: Map<string, AgentProvider>,
  policy: BillingPolicy = 'any',
): AgentConfigError | null {
  if (!isTaskAllowedForRole(agent.role, agent.taskType)) return 'ROLE_TASK_NOT_ALLOWED'
  if (!agent.modelId) return 'NO_MODEL_BOUND'
  const model = modelMap.get(agent.modelId)
  if (!model) return 'NO_MODEL_BOUND'
  if (!model.enabled) return 'MODEL_DISABLED'
  if (!providerMap.has(model.providerId)) return 'PROVIDER_MISSING'
  if (!isTaskAllowedForBilling(model.billing, agent.taskType, policy))
    return 'PAID_MODEL_NOT_ALLOWED_FOR_TASK'
  return null
}

export interface AgentRow {
  agent: AgentProfile
  model: AgentModel | null
  provider: AgentProvider | null
  mcpServers: McpServer[]
  error: AgentConfigError | null
}

export const selectAgentRows = createSelector(
  [
    selectAgents,
    selectAgentModelMap,
    selectAgentProviderMap,
    selectMcpServerMap,
    (state: RootState) => state.entities.billingPolicy ?? 'any',
  ],
  (agents, modelMap, providerMap, serverMap, policy): AgentRow[] =>
    agents.map((agent) => {
      const model = agent.modelId ? (modelMap.get(agent.modelId) ?? null) : null
      return {
        agent,
        model,
        provider: model ? (providerMap.get(model.providerId) ?? null) : null,
        mcpServers: agent.mcpServerIds
          .map((id) => serverMap.get(id))
          .filter((server): server is McpServer => Boolean(server)),
        error: agentConfigError(agent, modelMap, providerMap, policy),
      }
    }),
)

/** Dispatch history, newest first, with the rows a list needs. */
export interface RunRow {
  run: AgentRun
  taskTitle: string | null
  projectTitle: string | null
}

export const selectRunRows = createSelector(
  [selectAgentRuns, (state: RootState) => state.entities.tasks.entities, (state: RootState) => state.entities.projects.entities],
  (runs, tasks, projects): RunRow[] =>
    runs.map((run) => ({
      run,
      taskTitle: run.taskId ? (tasks[run.taskId]?.title ?? null) : null,
      projectTitle: run.projectId ? (projects[run.projectId]?.title ?? null) : null,
    })),
)

/**
 * Stage 44 — the newest run per task, so a board card can say why it stopped
 * without walking every run on each render.
 */
export const selectLatestRunByTask = createSelector([selectAgentRuns], (runs) => {
  const latest = new Map<string, AgentRun>()
  for (const run of runs) {
    if (!run.taskId) continue
    const current = latest.get(run.taskId)
    if (!current || (run.startedAt ?? '') > (current.startedAt ?? '')) latest.set(run.taskId, run)
  }
  return latest
})

export const selectRunningCount = createSelector([selectAgentRuns], (runs) =>
  runs.filter((run) => run.status === 'running').length,
)

export interface AgentConfigSummary {
  providers: number
  models: number
  free: number
  paid: number
  agents: number
  ready: number
  mcpServers: number
}

export const selectAgentConfigSummary = createSelector(
  [selectAgentProviders, selectAgentModels, selectAgentRows, selectMcpServers],
  (providers, models, rows, servers): AgentConfigSummary => ({
    providers: providers.length,
    models: models.length,
    free: models.filter((model) => model.billing === 'free').length,
    paid: models.filter((model) => model.billing === 'paid').length,
    agents: rows.length,
    ready: rows.filter((row) => !row.error && row.agent.enabled).length,
    mcpServers: servers.filter((server) => server.enabled).length,
  }),
)

/** Options for the task-type picker, e.g. the paid list for a reviewer. */
export const PAID_TASK_TYPE_LABELS: Record<AgentTaskType, boolean> = PAID_TASK_TYPES.reduce(
  (acc, taskType) => ({ ...acc, [taskType]: true }),
  {} as Record<AgentTaskType, boolean>,
)
