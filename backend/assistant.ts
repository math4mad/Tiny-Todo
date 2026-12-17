// P0 — the global assistant backend.
//
// One bounded model round-trip: build the prompt from the shared context
// envelope + library summary, ask a ready model, parse `{reply, actions}` and
// return validated actions for user confirmation. Applying actions (and the
// one-step undo of the last apply) goes through the same `mutateLibrary` write
// queue as MCP/peer writes.
import { createId, type AgentErrorCode, type AgentRun, type Library } from '../src/shared/types'
import {
  applyAssistantActions,
  applyAssistantUndo,
  buildAssistantPrompt,
  isWriteAssistantAction,
  parseAssistantAnswer,
  parseAssistantContext,
  validateAssistantAction,
  type AssistantAction,
  type AssistantActionResult,
  type AssistantUndoEntry,
} from '../src/shared/assistant'
import { chatCompletion } from './dispatch'
import { keyFor, loadEnv } from './agents'
import { currentLibrary, mutateLibrary } from './storage'

interface AssistantModelChoice {
  agent: Library['agents'][number] | null
  model: Library['agentModels'][number]
  provider: Library['agentProviders'][number]
  key: string | null
}

/** First usable agent-bound model, then any enabled model with a usable provider. */
export function selectAssistantModel(
  library: Library,
  values: Record<string, string>,
): AssistantModelChoice | null {
  const models = library.agentModels.filter((model) => !model.deletedAt && model.enabled)
  const providers = new Map(
    library.agentProviders.filter((provider) => !provider.deletedAt).map((provider) => [provider.id, provider]),
  )
  const agents = library.agents
    .filter((agent) => !agent.deletedAt && agent.enabled && agent.modelId)
    .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt))
  const orderedIds = [
    ...new Set([
      ...agents.map((agent) => agent.modelId as string),
      ...models.map((model) => model.id),
    ]),
  ]
  for (const modelId of orderedIds) {
    const model = models.find((item) => item.id === modelId)
    if (!model) continue
    const provider = providers.get(model.providerId)
    if (!provider) continue
    const { key } = keyFor(provider, values)
    if (provider.apiKeyRequired !== false && !key) continue
    const agent = agents.find((item) => item.modelId === model.id) ?? null
    return { agent, model, provider, key }
  }
  return null
}

export interface AssistantAskParams {
  text?: string
  context?: unknown
}

export async function askAssistant(app: TinyApp, params: AssistantAskParams) {
  const text = String(params?.text ?? '').trim()
  if (!text) return { ok: false, error: 'EMPTY_PROMPT' }

  const library = await currentLibrary()
  const context = parseAssistantContext(params.context)
  const paths = await app.paths()
  const { values } = await loadEnv(paths.data, paths.home, app)
  const choice = selectAssistantModel(library, values)
  if (!choice) {
    return { ok: false, error: 'NO_READY_MODEL' }
  }

  const systemPrompt = buildAssistantPrompt({ context, library })
  const started = Date.now()
  const startedAt = new Date().toISOString()
  const completion = await chatCompletion(
    choice.provider,
    choice.model,
    choice.key,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: text },
    ],
    45_000,
  )
  const finishedAt = new Date().toISOString()
  const durationMs = Date.now() - started

  if (!completion.ok) {
    await recordRun(app, {
      choice,
      contextProjectId: context.projectId,
      text,
      output: '',
      startedAt,
      finishedAt,
      durationMs,
      ok: false,
      errorCode: completion.errorCode ?? 'MODEL_CALL_FAILED',
      error: completion.error,
    })
    return {
      ok: false,
      error: completion.error || completion.errorCode || 'MODEL_CALL_FAILED',
      code: completion.errorCode ?? 'MODEL_CALL_FAILED',
    }
  }

  const parsed = parseAssistantAnswer(completion.text, library, { today: context.today })
  let actions = parsed.actions
  let rejected = [...parsed.rejected]
  if (!context.permissions.canWrite) {
    const dropped = actions.filter(isWriteAssistantAction).length
    if (dropped > 0) rejected.push('read-only context')
    actions = actions.filter((action) => !isWriteAssistantAction(action))
  }
  const needsConfirm = actions.some(isWriteAssistantAction)

  await recordRun(app, {
    choice,
    contextProjectId: context.projectId,
    text,
    output: parsed.reply.slice(0, 8000),
    startedAt,
    finishedAt,
    durationMs,
    ok: true,
    errorCode: null,
    error: '',
  })

  return {
    ok: true,
    reply: parsed.reply,
    actions,
    needsConfirm,
    rejected,
    model: choice.model.label,
  }
}

async function recordRun(
  app: TinyApp,
  input: {
    choice: AssistantModelChoice
    contextProjectId: string | null
    text: string
    output: string
    startedAt: string
    finishedAt: string
    durationMs: number
    ok: boolean
    errorCode: AgentErrorCode | null
    error: string
  },
): Promise<void> {
  const run: AgentRun = {
    id: createId('run'),
    agentId: input.choice.agent?.id ?? 'assistant',
    agentName: input.choice.agent?.name ?? 'Assistant',
    modelId: input.choice.model.id,
    billing: input.choice.model.billing,
    role: input.choice.agent?.role ?? 'summarizer',
    taskType: 'plan',
    taskId: null,
    projectId: input.contextProjectId,
    prompt: input.text.slice(0, 4000),
    status: input.ok ? 'ok' : input.errorCode === 'CANCELED' ? 'canceled' : 'error',
    errorCode: input.ok ? null : input.errorCode,
    error: input.ok ? '' : input.error.slice(0, 400),
    output: input.output,
    durationMs: input.durationMs,
    verification: null,
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
    deletedAt: null,
    updatedAt: input.finishedAt,
  }
  try {
    await mutateLibrary(app, (library) => ({
      ...library,
      agentRuns: [run, ...library.agentRuns],
    }))
  } catch (error) {
    // Recording must never turn a usable answer into an error.
    console.error('todo assistant: could not record run', error)
  }
}

let lastUndo: { entries: AssistantUndoEntry[]; at: string } | null = null

export async function applyAssistantPending(
  app: TinyApp,
  params: { actions?: unknown },
) {
  const rawActions = Array.isArray(params?.actions) ? params.actions : []
  if (rawActions.length === 0) return { ok: false, error: 'NO_ACTIONS' }

  const library = await currentLibrary()
  const checked: AssistantAction[] = []
  for (const raw of rawActions) {
    const result = validateAssistantAction(raw, library)
    if (!result.ok) return { ok: false, error: result.reason }
    checked.push(result.action)
  }
  if (!checked.some(isWriteAssistantAction)) {
    const outcome = applyAssistantActions(library, checked)
    return { ok: true, results: outcome.results, canUndo: false }
  }

  const now = new Date().toISOString()
  let outcome: { results: AssistantActionResult[]; undo: AssistantUndoEntry[] } | null = null
  try {
    await mutateLibrary(app, (current) => {
      const actions: AssistantAction[] = []
      for (const raw of rawActions) {
        const result = validateAssistantAction(raw, current)
        if (!result.ok) throw new Error(result.reason)
        actions.push(result.action)
      }
      const applied = applyAssistantActions(current, actions, { now })
      outcome = { results: applied.results, undo: applied.undo }
      return applied.library
    })
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  if (!outcome) return { ok: false, error: 'APPLY_FAILED' }
  const result = outcome as { results: AssistantActionResult[]; undo: AssistantUndoEntry[] }
  lastUndo = result.undo.length > 0 ? { entries: result.undo, at: now } : null
  return {
    ok: true,
    results: result.results,
    canUndo: result.undo.length > 0,
  }
}

export async function undoAssistant(app: TinyApp) {
  if (!lastUndo || lastUndo.entries.length === 0) {
    return { ok: false, error: 'NOTHING_TO_UNDO' }
  }
  const entries = lastUndo.entries
  const previousAt = lastUndo.at
  lastUndo = null
  const now = new Date().toISOString()
  try {
    await mutateLibrary(app, (library) => applyAssistantUndo(library, entries, { now }))
    return { ok: true }
  } catch (error) {
    lastUndo = { entries, at: previousAt }
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Test helper: clear the one-step undo slot between cases. */
export function resetAssistantUndo(): void {
  lastUndo = null
}
