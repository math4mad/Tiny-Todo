// P1 — the global assistant backend: pi agent execution, streaming/stop,
// machine-local settings, confirmed writes, a real undo stack and audit rows.
import { createId, type AgentErrorCode, type AgentRun } from '../src/shared/types'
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
import { currentLibrary, mutateLibrary, recordAudit } from './storage'
import { sendPi, respondPermission, stopSeat } from './seatRuntime'
import { saveSeatThreads, seatPreferences } from './seatPrefs'
import { applyAssistantSettings, resolveAssistantSettings } from './assistantSettings'
import { refreshAssistantHotkey } from './hotkey'
import type { SeatRunEvent } from '../src/shared/seatChat'

/** One pi session for the global assistant, independent of project task runs. */
export const ASSISTANT_THREAD = 'assistant#pi'

const activeRequests = new Map<string, AbortController>()

function emitAssistant(app: TinyApp, event: AssistantStreamEvent): void {
  try {
    app.push('assistant:event', event)
  } catch {
    // a closed window must not fail the request
  }
}

function assistantTimeoutMs(): number {
  const env = (globalThis as { tjs?: { env?: Record<string, string | undefined> } }).tjs?.env
  const raw = Number(env?.TODO_ASSISTANT_TIMEOUT_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : 60_000
}

export interface PiPromptResult {
  ok: boolean
  text?: string
  error?: string
  code?: string
}

/**
 * Run one prompt through the pi CLI seat and stream its deltas. The assistant
 * stays read-only: pi gets the `read` tool policy and never edits the repo.
 */
export async function runAssistantPi(
  app: TinyApp,
  input: {
    requestId: string
    prompt: string
    signal?: AbortSignal
    onDelta?: (delta: string) => void
    timeoutMs?: number
  },
): Promise<PiPromptResult> {
  const paths = await app.paths()
  let settled = false
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | null = null

  return new Promise<PiPromptResult>((resolve) => {
    const finish = (result: PiPromptResult) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve(result)
    }

    const onAbort = () => {
      stopSeat(ASSISTANT_THREAD)
      finish({ ok: false, error: 'Canceled by user', code: 'CANCELED' })
    }
    if (input.signal?.aborted) return onAbort()
    input.signal?.addEventListener('abort', onAbort, { once: true })

    const emit = (event: SeatRunEvent) => {
      if (event.runId !== input.requestId) return
      if (event.kind === 'delta') {
        input.onDelta?.(event.text)
        return
      }
      if (event.kind === 'tool') {
        emitAssistant(app, {
          requestId: input.requestId,
          kind: 'tool',
          tool: { name: event.name, status: event.status, detail: event.summary },
        })
        return
      }
      if (event.kind === 'permission') {
        // The assistant is read-only; never let a gated tool run unattended.
        respondPermission(ASSISTANT_THREAD, event.requestId, false)
        return
      }
      if (event.kind === 'error') {
        void saveSeatThreads(app)
        if (input.signal?.aborted) return finish({ ok: false, error: 'Canceled by user', code: 'CANCELED' })
        if (timedOut) return finish({ ok: false, error: 'Request timed out', code: 'TIMEOUT' })
        return finish({ ok: false, error: event.message, code: 'MODEL_CALL_FAILED' })
      }
      if (event.kind === 'done') {
        void saveSeatThreads(app)
        finish({ ok: true, text: event.text })
      }
    }

    timer = setTimeout(() => {
      timedOut = true
      stopSeat(ASSISTANT_THREAD)
    }, input.timeoutMs ?? assistantTimeoutMs())

    try {
      const outcome = sendPi({
        threadKey: ASSISTANT_THREAD,
        cwd: paths.data,
        text: input.prompt,
        runId: input.requestId,
        emit,
        policy: 'read',
      })
      if (outcome === 'rejected') {
        finish({ ok: false, error: 'Assistant is busy', code: 'PI_BUSY' })
      }
    } catch (error) {
      finish({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        code: 'PI_UNAVAILABLE',
      })
    }
  })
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
    const systemPrompt = buildAssistantPrompt({ context, library, history })
    const prompt = `${systemPrompt}\n\nUser request:\n${text}`

    const started = Date.now()
    const startedAt = new Date().toISOString()
    const result = await runAssistantPi(app, {
      requestId,
      prompt,
      signal: controller.signal,
      onDelta: (delta) => emitAssistant(app, { requestId, kind: 'delta', text: delta }),
    })

    const finishedAt = new Date().toISOString()
    const durationMs = Date.now() - started

    if (!result.ok) {
      const errorCode = (result.code ?? 'MODEL_CALL_FAILED') as AgentErrorCode
      await recordRun(app, {
        contextProjectId: context.projectId,
        text,
        output: '',
        startedAt,
        finishedAt,
        durationMs,
        ok: false,
        errorCode,
        error: result.error ?? '',
      })
      if (result.code === 'CANCELED') {
        return { ok: false, error: 'CANCELED', code: 'CANCELED', requestId }
      }
      return {
        ok: false,
        error: result.error || result.code || 'MODEL_CALL_FAILED',
        code: result.code ?? 'MODEL_CALL_FAILED',
        requestId,
      }
    }

    const finalText = result.text ?? ''
    const latestLibrary = await currentLibrary()
    const parsed = parseAssistantAnswer(finalText, latestLibrary, { today: context.today })
    let actions = parsed.actions
    const rejected = [...parsed.rejected]
    if (!context.permissions.canWrite || !settings.allowWrites) {
      const dropped = actions.filter(isWriteAssistantAction).length
      if (dropped > 0) rejected.push('write actions disabled')
      actions = actions.filter((action) => !isWriteAssistantAction(action))
    }
    const needsConfirm = actions.some(isWriteAssistantAction)

    await recordRun(app, {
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
      model: 'pi',
      steps: 1,
      toolRuns: 0,
    }
  } finally {
    activeRequests.delete(requestId)
  }
}

/** One-shot pi answer for the dock's quick commands (no todo actions). */
export async function quickAssistant(app: TinyApp, params: { prompt?: string }): Promise<PiPromptResult> {
  const prompt = String(params?.prompt ?? '').trim()
  if (!prompt) return { ok: false, error: 'EMPTY_PROMPT', code: 'EMPTY_PROMPT' }
  const settings = await resolveAssistantSettings(app)
  if (!settings.enabled) return { ok: false, error: 'DISABLED', code: 'DISABLED' }
  const requestId = createId('ast')
  const controller = new AbortController()
  activeRequests.set(requestId, controller)
  try {
    const result = await runAssistantPi(app, { requestId, prompt, signal: controller.signal })
    if (!result.ok) return result
    return { ok: true, text: result.text ?? '' }
  } finally {
    activeRequests.delete(requestId)
  }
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
    agentId: 'pi',
    agentName: 'pi',
    modelId: seatPreferences().models.pi ?? 'pi',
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
