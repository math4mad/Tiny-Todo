/**
 * Stage 11 — dispatch: run one or more agents on a prompt (parallel).
 */
import { createId } from '../src/shared/types'
import type { ChatEffort } from '../src/shared/types'
import { loadEnv, keyFor } from './agents'
import {
  agentDecision,
  blockedRun,
  runAgent,
  runBlocker,
  startRun,
  type DispatchContext,
  type DispatchAgentInput,
} from './dispatch'
import { currentLibrary, mutateLibrary } from './storage'
import { resolveModelDefaults } from './modelDefaults'
import { resolveDefaultModel } from '../src/shared/modelSelection'

/**
 * Stage 11 — run one or more agents on a prompt.
 *
 * Rows are written twice: `running` before the calls start (so the UI can show
 * "3 workers in flight") and finalised after. A blocked agent never opens a
 * socket, but it still gets a run row with the reason, which is what makes a
 * misconfiguration visible instead of silent.
 */
export async function dispatchAgents(
  app: TinyApp,
  params: {
    agentIds?: string[]
    role?: string
    taskType?: string
    prompt?: string
    taskId?: string | null
    projectId?: string | null
    /** P1-3 — 对话级模型覆盖：整轮都用它；未给或已删除时回落到 Agent 自己的模型。 */
    modelId?: string | null
    /** P1-3 — 对话级 effort 覆盖，写进请求体的 `reasoning_effort`。 */
    effort?: ChatEffort
    /** P1-3 — 用户停止当前轮次时触发。 */
    signal?: AbortSignal
  },
) {
  const prompt = String(params.prompt ?? '').trim()
  if (!prompt) throw new Error('prompt is required')

  const paths = await app.paths()
  const library = await currentLibrary()
  const { values } = await loadEnv(paths.data, paths.home, app)
  const modelDefaults = await resolveModelDefaults(app)
  const projectId = params.projectId ?? null
  const projectDefaultId = resolveDefaultModel({
    projectOverride: projectId ? (modelDefaults.projects[projectId] ?? null) : null,
    hostDefault: modelDefaults.host,
    builtIn: null,
  }).modelId
  const models = new Map(library.agentModels.filter((m) => !m.deletedAt).map((m) => [m.id, m]))
  const providers = new Map(library.agentProviders.filter((p) => !p.deletedAt).map((p) => [p.id, p]))

  const wanted = new Set(params.agentIds ?? [])
  const candidates = library.agents.filter((agent) => {
    if (agent.deletedAt) return false
    if (wanted.size > 0) return wanted.has(agent.id)
    if (params.role && agent.role !== params.role) return false
    if (params.taskType && agent.taskType !== params.taskType) return false
    return true
  })
  if (candidates.length === 0) throw new Error('No agent matches that selector')

  const context: DispatchContext = {
    prompt,
    taskId: params.taskId ?? null,
    projectId: params.projectId ?? null,
  }

  const options = {
    keyFor: (provider: { apiKeyEnv: string }) => keyFor(provider as never, values).key,
    now: () => new Date().toISOString(),
    idFor: () => createId('run'),
    effort: params.effort,
    signal: params.signal,
  }

  // 覆盖是「这一轮」的：只替换本次的模型，不写回 agent.modelId。
  // Stage 61 — 显式线程覆盖优先；否则项目覆盖 / 主机默认（若显式设了）生效。
  const override = params.modelId
    ? (models.get(params.modelId) ?? null)
    : projectDefaultId
      ? (models.get(projectDefaultId) ?? null)
      : null

  const inputs: DispatchAgentInput[] = []
  const skipped: { agentId: string; errorCode: string }[] = []
  const blocked = []
  for (const agent of candidates) {
    const model = override ?? (agent.modelId ? (models.get(agent.modelId) ?? null) : null)
    const provider = model ? (providers.get(model.providerId) ?? null) : null
    const policy = library.billingPolicy ?? 'any'
    const blocker = runBlocker(agent, model, provider, policy)
    // The guardrail decides, not this loop: `start` is the only outcome that
    // may open a socket (Stage 40).
    const decision = agentDecision(blocker, false, policy)
    if (decision.kind !== 'start') {
      const reason = blocker ?? 'INTERNAL'
      skipped.push({ agentId: agent.id, errorCode: reason })
      // recorded, but nothing was sent — that is the point of checking first
      blocked.push(blockedRun(agent, model, context, reason, options))
      continue
    }
    inputs.push({ agent, model: model as NonNullable<typeof model>, provider: provider as NonNullable<typeof provider> })
  }

  const started = inputs.map((input) => startRun(input, context, options))
  const rows = [...started, ...blocked]
  await mutateLibrary(app, (library) => ({ ...library, agentRuns: [...rows, ...library.agentRuns] }))

  const finished = await Promise.all(
    inputs.map((input, index) => runAgent(library, input, started[index], context, options)),
  )

  const byId = new Map(finished.map((run) => [run.id, run]))
  await mutateLibrary(app, (library) => ({
    ...library,
    agentRuns: library.agentRuns.map((run) => byId.get(run.id) ?? run),
  }))

  return { runs: [...finished, ...blocked], skipped }
}
