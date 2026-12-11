/** tiny API handlers: provider keys, dispatch and one-shot model tests. */
import type { AgentModel, AgentProvider } from '../../src/shared/types'
import { providerStatuses, testModel } from '../agents'
import { dispatchAgents } from '../agentDispatch'

export const agentsApi: Record<string, TinyApiHandler> = {
  'agents:env': async ({ providers }: { providers: AgentProvider[] }, app: TinyApp) => {
    const paths = await app.paths()
    return providerStatuses(Array.isArray(providers) ? providers : [], paths.data, paths.home)
  },

  /** Stage 11 — dispatch a prompt to one or more agents (parallel). */
  'agents:dispatch': async (
    params: {
      agentIds?: string[]
      role?: string
      taskType?: string
      prompt?: string
      taskId?: string | null
      projectId?: string | null
    },
    app: TinyApp,
  ) => dispatchAgents(app, params),

  /** Stage 10 — one tiny completion to prove endpoint + key + model id. */
  'agents:test': async (
    { provider, model }: { provider: AgentProvider; model: AgentModel },
    app: TinyApp,
  ) => {
    const paths = await app.paths()
    if (!provider || !model) throw new Error('provider and model are required')
    return testModel(provider, model, paths.data, paths.home)
  },

  /** Stage 7 — one bounded slice of a project's git history for the graph. */
}
