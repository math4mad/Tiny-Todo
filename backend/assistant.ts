// P1 — the global assistant backend: bounded tool loop, streaming/stop,
// machine-local settings, confirmed writes, a real undo stack and audit rows.
import { createId, type AgentErrorCode, type AgentRun, type Library } from '../src/shared/types'
import {
  applyAssistantActions,
  applyAssistantUndo,
  buildAssistantPrompt,
  isWriteAssistantAction,
  normalizeAssistantHistory,
  parseAssistantAnswer,
  parseAssistantContext,
  validateAssistantAction,
  type AssistantAction,
  type AssistantActionResult,
  type AssistantStreamEvent,
  type AssistantUndoEntry,
} from '../src/shared/assistant'
import { normalizeAssistantSettings, type AssistantSettings, type AssistantSettingsPatch } from '../src/shared/assistantSettings'
import { chatCompletion, type Message } from './dispatch'
import { keyFor, loadEnv } from './agents'
import { currentLibrary, mutateLibrary, recordAudit } from './storage'
import {
  ASSISTANT_READ_ONLY_TOOLS,
  TODO_TOOL_DEFINITIONS,
  createTodoToolDispatcher,
  toolResultText,
} from './mcp/dispatch'
import type { Json, McpStore, McpOptions as ToolMcpOptions } from './mcp/types'
import { applyAssistantSettings, resolveAssistantSettings } from './assistantSettings'
import { refreshAssistantHotkey } from './hotkey'

interface AssistantModelChoice {
  agent: Library['agents'][number] | null
  model: Library['agentModels'][number]
  provider: Library['agentProviders'][number]
  key: string | null
}

/** First usable preferred/agent-bound model, then any enabled model with a usable provider. */
export function selectAssistantModel(
  library: Library,
  values: Record<string, string>,
  preferredModelId: string | null = null,
): AssistantModelChoice | null {
  const models = library.agentModels.filter((model) => !model.deletedAt && model.enabled)
  const providers = new Map(
    library.agentProviders.filter((provider) => !provider.deletedAt).map((provider) => [provider.id, provider]),
  )
  const resolve = (model: Library['agentModels'][number] | undefined): AssistantModelChoice | null => {
    if (!model) return null
    const provider = providers.get(model.providerId)
    if (!provider) return null
    const { key } = keyFor(provider, values)
    if (provider.apiKeyRequired !== false && !key) return null
    const agents = library.agents
      .filter((agent) => !agent.deletedAt && agent.enabled && agent.modelId === model.id)
      .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt))
    return { agent: agents[0] ?? null, model, provider, key }
  }
  if (preferredModelId) {
    const preferred = resolve(models.find((model) => model.id === preferredModelId))
    if (preferred) return preferred
  }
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
    const choice = resolve(models.find((model) => model.id === modelId))
    if (choice) return choice
  }
  return null
}

const READ_ONLY_TOOL_DEFS = TODO_TOOL_DEFINITIONS.filter((tool) =>
  ASSISTANT_READ_ONLY_TOOLS.has(tool.name),
).map((tool) => ({
  type: 'function',
  function: {
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
  },
}))

const activeRequests = new Map<string, AbortController>()

function emitAssistant(app: TinyApp, event: AssistantStreamEvent): void {
  try {
    app.push('assistant:event', event)
  } catch {
    // a closed window must not fail the request
  }
}

function makeToolDispatcher(app: TinyApp): ReturnType<typeof createTodoToolDispatcher> {
  const store: McpStore = {
    read: currentLibrary,
    write: (mutate, source) => mutateLibrary(app, mutate, { source }),
  }
  const options: ToolMcpOptions = {
    store,
    token: '',
    apiToken: '',
    port: 0,
    version: 'assistant',
  }
  return createTodoToolDispatcher({ store, options })
}

export interface AssistantAskParams {
  text?: string
  context?: unknown
  history?: unknown
  /** client-generated id so `assistant:stop` can cancel this request */
  requestId?: string
}

export async function askAssistant(app: TinyApp, params: AssistantAskParams) {
  const text = String(params?.text ?? '').trim()
  if (!text) return { ok: false, error: 'EMPTY_PROMPT' }

  const settings = await resolveAssistantSettings(app)
  if (!settings.enabled) return { ok: false, error: 'DISABLED', code: 'DISABLED' }

  const requestId = typeof params.requestId === 'string' && params.requestId ? params.requestId : createId('ast')
  const controller = new AbortController()
  activeRequests.set(requestId, controller)

  try {
    const library = await currentLibrary()
    const context = parseAssistantContext(params.context)
    const history = normalizeAssistantHistory(params.history)
    const paths = await app.paths()
    const { values } = await loadEnv(paths.data, paths.home, app)
    const choice = selectAssistantModel(library, values, settings.modelId)
    if (!choice) {
      return { ok: false, error: 'NO_READY_MODEL', code: 'NO_READY_MODEL', requestId }
    }

    const systemPrompt = buildAssistantPrompt({ context, library, history })
    let messages: Message[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: text },
    ]
    const started = Date.now()
    const startedAt = new Date().toISOString()
    const dispatcher = makeToolDispatcher(app)
    let finalText = ''
    let steps = 0
    let toolRuns = 0
    let failure: { error: string; errorCode: AgentErrorCode | null } | null = null

    if (settings.maxSteps > 0) {
      for (let step = 0; step < settings.maxSteps; step += 1) {
        if (controller.signal.aborted) break
        steps = step + 1
        const completion = await chatCompletion(
          choice.provider,
          choice.model,
          choice.key,
          messages,
          toolTimeoutMs(),
          {
            signal: controller.signal,
            tools: READ_ONLY_TOOL_DEFS,
            stream: true,
            onDelta: (delta) => emitAssistant(app, { requestId, kind: 'delta', text: delta }),
          },
        )
        if (!completion.ok) {
          failure = { error: completion.error, errorCode: completion.errorCode }
          break
        }
        finalText = completion.text
        const calls = completion.toolCalls ?? []
        if (calls.length === 0) break

        messages = [
          ...messages,
          { role: 'assistant', content: completion.text || null, tool_calls: calls },
        ]
        for (const call of calls) {
          if (controller.signal.aborted) break
          const name = call.function.name
          emitAssistant(app, {
            requestId,
            kind: 'tool',
            tool: { name, status: 'start' },
          })
          let resultText: string
          let status: 'end' | 'error' = 'end'
          try {
            if (!ASSISTANT_READ_ONLY_TOOLS.has(name)) {
              throw new Error(`Tool ${name} is not allowed in automatic read-only mode`)
            }
            let args: Json = {}
            try {
              args = call.function.arguments ? (JSON.parse(call.function.arguments) as Json) : {}
            } catch {
              throw new Error('Invalid JSON arguments')
            }
            const result = await dispatcher.callTool(name, args ?? {})
            resultText = toolResultText(result).slice(0, 6000)
            toolRuns += 1
          } catch (error) {
            status = 'error'
            resultText = `Error: ${error instanceof Error ? error.message : String(error)}`
          }
          emitAssistant(app, {
            requestId,
            kind: 'tool',
            tool: { name, status, detail: resultText.slice(0, 120) },
          })
          messages = [
            ...messages,
            { role: 'tool', tool_call_id: call.id, content: resultText },
          ]
        }
        if (step === settings.maxSteps - 1) {
          // Hit the loop cap: force a final text-only answer below.
          messages = [
            ...messages,
            {
              role: 'user',
              content: 'Give your final answer now using the tool results above. Do not call more tools.',
            },
          ]
          finalText = ''
        }
      }
    }

    if (!failure && controller.signal.aborted) {
      failure = { error: 'Canceled by user', errorCode: 'CANCELED' }
    }

    if (!failure && !finalText.trim() && settings.maxSteps > 0) {
      // Either the cap was hit or a provider returned empty content: one final
      // tools-free streaming call gives the user a readable answer.
      const completion = await chatCompletion(
        choice.provider,
        choice.model,
        choice.key,
        messages,
        toolTimeoutMs(),
        {
          signal: controller.signal,
          stream: true,
          onDelta: (delta) => emitAssistant(app, { requestId, kind: 'delta', text: delta }),
        },
      )
      if (!completion.ok) failure = { error: completion.error, errorCode: completion.errorCode }
      else finalText = completion.text
    }

    if (!failure && !finalText.trim()) {
      failure = { error: 'Empty model response', errorCode: 'MODEL_CALL_FAILED' }
    }

    const finishedAt = new Date().toISOString()
    const durationMs = Date.now() - started

    if (failure) {
      await recordRun(app, {
        choice,
        contextProjectId: context.projectId,
        text,
        output: '',
        startedAt,
        finishedAt,
        durationMs,
        ok: false,
        errorCode: failure.errorCode ?? 'MODEL_CALL_FAILED',
        error: failure.error,
      })
      if (controller.signal.aborted || failure.errorCode === 'CANCELED') {
        return { ok: false, error: 'CANCELED', code: 'CANCELED', requestId }
      }
      return {
        ok: false,
        error: failure.error || failure.errorCode || 'MODEL_CALL_FAILED',
        code: failure.errorCode ?? 'MODEL_CALL_FAILED',
        requestId,
      }
    }

    const latestLibrary = await currentLibrary()
    const parsed = parseAssistantAnswer(finalText, latestLibrary, { today: context.today })
    let actions = parsed.actions
    let rejected = [...parsed.rejected]
    if (!context.permissions.canWrite || !settings.allowWrites) {
      const dropped = actions.filter(isWriteAssistantAction).length
      if (dropped > 0) rejected.push('write actions disabled')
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
      requestId,
      reply: parsed.reply,
      actions,
      needsConfirm,
      rejected,
      model: choice.model.label,
      steps,
      toolRuns,
    }
  } finally {
    activeRequests.delete(requestId)
  }
}

function toolTimeoutMs(): number {
  const env = (globalThis as { tjs?: { env?: Record<string, string | undefined> } }).tjs?.env
  const raw = Number(env?.TODO_ASSISTANT_TIMEOUT_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : 60_000
}

/** Abort an in-flight assistant request (the page's Stop button). */
export function stopAssistant(requestId: unknown) {
  const id = typeof requestId === 'string' ? requestId : ''
  const controller = id ? activeRequests.get(id) : undefined
  if (!controller) return { ok: false }
  controller.abort()
  return { ok: true }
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

/* ── apply / undo stack / audit ──────────────────────────────────────────── */

interface UndoBatch {
  id: string
  entries: AssistantUndoEntry[]
  at: string
}

const MAX_UNDO_BATCHES = 10
let undoStack: UndoBatch[] = []

function auditDetail(action: AssistantAction): string {
  if (action.kind === 'create_task') return action.title.slice(0, 80)
  if (action.kind === 'update_task') return Object.keys(action.patch).join(',')
  if (action.kind === 'complete_task') return action.completed ? 'completed' : 'reopened'
  if (action.kind === 'create_memo') return action.title.slice(0, 80)
  return action.uri.slice(0, 120)
}

function actionTarget(action: AssistantAction, res: AssistantActionResult | undefined): string | null {
  if (action.kind === 'create_task') return res && 'taskId' in res ? res.taskId : null
  if (action.kind === 'update_task' || action.kind === 'complete_task') return action.id
  if (action.kind === 'create_memo') {
    return res && res.kind === 'create_memo' ? res.memoId : action.taskId
  }
  return action.uri
}

export async function applyAssistantPending(app: TinyApp, params: { actions?: unknown }) {
  const rawActions = Array.isArray(params?.actions) ? params.actions : []
  if (rawActions.length === 0) return { ok: false, error: 'NO_ACTIONS' }
  const settings = normalizeAssistantSettings(await resolveAssistantSettings(app))
  if (!settings.enabled) return { ok: false, error: 'DISABLED' }

  const library = await currentLibrary()
  const checked: AssistantAction[] = []
  for (const raw of rawActions) {
    const result = validateAssistantAction(raw, library)
    if (!result.ok) return { ok: false, error: result.reason }
    if (isWriteAssistantAction(result.action) && !settings.allowWrites) {
      return { ok: false, error: 'WRITE_DISABLED' }
    }
    checked.push(result.action)
  }
  if (!checked.some(isWriteAssistantAction)) {
    const outcome = applyAssistantActions(library, checked)
    return { ok: true, results: outcome.results, canUndo: false, undoCount: undoStack.length }
  }

  const now = new Date().toISOString()
  let outcome: { results: AssistantActionResult[]; undo: AssistantUndoEntry[]; actions: AssistantAction[] } | null = null
  try {
    await mutateLibrary(
      app,
      (current) => {
        const actions: AssistantAction[] = []
        for (const raw of rawActions) {
          const result = validateAssistantAction(raw, current)
          if (!result.ok) throw new Error(result.reason)
          actions.push(result.action)
        }
        const applied = applyAssistantActions(current, actions, { now })
        outcome = { results: applied.results, undo: applied.undo, actions }
        return applied.library
      },
      { source: 'assistant' },
    )
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  if (!outcome) return { ok: false, error: 'APPLY_FAILED' }
  const result = outcome as {
    results: AssistantActionResult[]
    undo: AssistantUndoEntry[]
    actions: AssistantAction[]
  }
  if (result.undo.length > 0) {
    undoStack.push({ id: createId('undo'), entries: result.undo, at: now })
    if (undoStack.length > MAX_UNDO_BATCHES) undoStack = undoStack.slice(-MAX_UNDO_BATCHES)
  }
  for (let index = 0; index < result.actions.length; index += 1) {
    const action = result.actions[index]
    const res = result.results[index]
    const target = actionTarget(action, res)
    recordAudit({
      action: `assistant.${action.kind}`,
      source: 'assistant',
      target,
      detail: auditDetail(action),
      result: 'ok',
    })
  }
  return {
    ok: true,
    results: result.results,
    canUndo: result.undo.length > 0,
    undoCount: undoStack.length,
  }
}

export async function undoAssistant(app: TinyApp) {
  const batch = undoStack.pop()
  if (!batch || batch.entries.length === 0) {
    return { ok: false, error: 'NOTHING_TO_UNDO', canUndo: undoStack.length > 0 }
  }
  const now = new Date().toISOString()
  try {
    await mutateLibrary(app, (library) => applyAssistantUndo(library, batch.entries, { now }), {
      source: 'assistant',
    })
    recordAudit({
      action: 'assistant.undo',
      source: 'assistant',
      target: batch.id,
      detail: `${batch.entries.length} entities`,
      result: 'ok',
    })
    return { ok: true, canUndo: undoStack.length > 0, undoCount: undoStack.length }
  } catch (error) {
    undoStack.push(batch)
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      canUndo: true,
      undoCount: undoStack.length,
    }
  }
}

/** P1-3 settings passthrough for the tiny API. */
export async function getAssistantSettings(app: TinyApp): Promise<AssistantSettings> {
  return resolveAssistantSettings(app)
}

export async function setAssistantSettings(
  app: TinyApp,
  patch: AssistantSettingsPatch,
): Promise<AssistantSettings> {
  const next = await applyAssistantSettings(app, patch ?? {})
  // P2-1 — settings can change the combo or switch the global hotkey off.
  await refreshAssistantHotkey(app)
  return next
}

/** Test helpers. */
export function resetAssistantUndo(): void {
  undoStack = []
}

export function assistantUndoCount(): number {
  return undoStack.length
}
