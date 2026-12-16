/** tiny API handlers: provider keys, key storage and one-shot model tests. */
import type { AgentModel, AgentProvider } from '../../src/shared/types'
import { detectProjectRoot, listProviderModels, providerStatuses, testModel } from '../agents'
import { dispatchAgents } from '../agentDispatch'
import { clearProviderKey, reportEnvStorage, saveProviderKey } from '../providerKeys'

export const agentsApi: Record<string, TinyApiHandler> = {
  'agents:env': async ({ providers }: { providers: AgentProvider[] }, app: TinyApp) => {
    const paths = await app.paths()
    return providerStatuses(Array.isArray(providers) ? providers : [], paths.data, paths.home, app)
  },

  /**
   * Stage 58 — save one provider key. The page posts the value once; it is
   * never returned. Keychain first, `<data>/.env` (0600) as the fallback.
   */
  'agents:key:set': async (
    { envName, value }: { envName?: string; value?: string },
    app: TinyApp,
  ) => {
    const paths = await app.paths()
    return saveProviderKey(app, paths.data, String(envName ?? ''), String(value ?? ''))
  },

  /** Remove a key from the keychain and from the app-owned `.env`. */
  'agents:key:clear': async ({ envName }: { envName?: string }, app: TinyApp) => {
    const paths = await app.paths()
    return clearProviderKey(app, paths.data, String(envName ?? ''))
  },

  /** Which files keys are read from, plus the names stored in the keychain. */
  'agents:env:storage': async (_params: unknown, app: TinyApp) => {
    const paths = await app.paths()
    return reportEnvStorage(app, {
      data: paths.data,
      home: paths.home,
      projectRoot: await detectProjectRoot(),
    })
  },

  /** Put the app data folder in front of the user (secrets live there). */
  'agents:env:reveal': async (_params: unknown, app: TinyApp) => {
    const paths = await app.paths()
    await tjs.makeDir(paths.data, { recursive: true })
    await app.shell.open(paths.data)
    return paths.data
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

  /**
   * Stage 61 — GET {baseURL}/models with the locally resolved key. Only ids
   * and owners come back; the key never leaves the backend.
   */
  'agents:models': async ({ provider }: { provider?: AgentProvider }, app: TinyApp) => {
    const paths = await app.paths()
    if (!provider) throw new Error('provider is required')
    return listProviderModels(provider, paths.data, paths.home, app)
  },

  /** Stage 10 — one tiny completion to prove endpoint + key + model id. */
  'agents:test': async (
    { provider, model }: { provider: AgentProvider; model: AgentModel },
    app: TinyApp,
  ) => {
    const paths = await app.paths()
    if (!provider || !model) throw new Error('provider and model are required')
    return testModel(provider, model, paths.data, paths.home, app)
  },
}
