/**
 * P1-5 — confirmed handoff from TinyTodo's global assistant to a T3 Code
 * session agent.
 *
 * The assistant may look up candidate threads and build a concise draft, but
 * an external send only happens after an explicit `confirm: true`. Cancel
 * paths return before any T3 call and never touch the library. Tokens stay in
 * the T3 config layer and never enter drafts, receipts, UI or audit detail.
 */
import { createId, type Library, type Project, type Task } from '../src/shared/types'
import {
  buildHandoffDraft,
  redactSecrets,
  type HandoffCandidate,
  type HandoffDraft,
  type HandoffReceipt,
  type HandoffReceiptItem,
  type HandoffReceiptResult,
  type HandoffSendReceipt,
  type HandoffSendResult,
  type HandoffTargetsResult,
} from '../src/shared/handoff'
import type { T3ThreadReadItem, T3ThreadSummary } from './t3/types'
import type { T3ReadService } from './t3/service'
import { createT3ReadServiceForApp } from './t3/loadConfig'
import { readMachineName } from './machine'
import { currentLibrary, recordAudit } from './storage'

export interface HandoffTargetsParams {
  taskId?: string
  todoProject?: string
  hint?: string
  instruction?: string
}

export interface HandoffSendParams extends HandoffTargetsParams {
  threadId?: string
  mode?: 'auto' | 'queue' | 'steer' | 'restart'
  environmentId?: string
  /** Must be the boolean true; anything else is treated as cancel. */
  confirm?: boolean
}

export interface HandoffReceiptParams {
  threadId?: string
  runId?: string
  timeoutMs?: number
}

export interface HandoffOptions {
  /** Test seam; production resolves the T3 service from app env/config. */
  service?: T3ReadService
}

interface HandoffContext {
  task: Task
  project: Project | null
  todoProject: string
  draft: HandoffDraft
}

function candidateOf(thread: T3ThreadSummary): HandoffCandidate {
  const candidate: HandoffCandidate = {
    threadId: thread.threadId,
    projectId: thread.projectId,
    title: thread.title,
    status: thread.status,
  }
  if (thread.link) candidate.link = thread.link
  if (thread.updatedAt) candidate.updatedAt = thread.updatedAt
  if (typeof thread.settled === 'boolean') candidate.settled = thread.settled
  return candidate
}

function findProject(library: Library, input: HandoffTargetsParams, task: Task): Project | null {
  const ref = input.todoProject?.trim()
  return (
    library.projects.find(
      (project) =>
        !project.deletedAt &&
        project.id === task.projectId &&
        (!ref || project.id === ref || project.key === ref || project.title === ref),
    ) ??
    library.projects.find(
      (project) =>
        !project.deletedAt &&
        (project.id === task.projectId ||
          (ref ? project.key === ref || project.title === ref || project.id === ref : false)),
    ) ??
    null
  )
}

function resolveHandoffContext(
  library: Library,
  params: HandoffTargetsParams,
): { ok: true; context: HandoffContext } | { ok: false; code: string; error: string } {
  const taskId = typeof params?.taskId === 'string' ? params.taskId.trim() : ''
  if (!taskId) return { ok: false, code: 'no_task', error: 'Choose a to-do to hand off first.' }
  const task = library.tasks.find((item) => item.id === taskId && !item.deletedAt)
  if (!task) return { ok: false, code: 'no_task', error: `Unknown to-do "${taskId}".` }
  const project = findProject(library, params, task)
  const hintProject = typeof params?.todoProject === 'string' ? params.todoProject.trim() : ''
  const todoProject =
    hintProject || project?.key || project?.title || project?.id || task.projectId || ''
  if (!todoProject) {
    return {
      ok: false,
      code: 'no_match',
      error: 'This to-do has no project to match against T3 Code.',
    }
  }
  const draft = buildHandoffDraft({
    task,
    project,
    instruction: typeof params?.instruction === 'string' ? params.instruction : '',
  })
  return { ok: true, context: { task, project, todoProject, draft } }
}

function targetHint(context: HandoffContext, params: HandoffTargetsParams): string {
  const hint = typeof params?.hint === 'string' ? params.hint.trim() : ''
  return hint || context.task.title
}

function serviceFor(app: TinyApp, options?: HandoffOptions): T3ReadService {
  return options?.service ?? createT3ReadServiceForApp(app)
}

async function operatorLabel(): Promise<string> {
  try {
    const machine = await readMachineName()
    return machine ? `assistant@${machine}` : 'assistant'
  } catch {
    return 'assistant'
  }
}

function auditSend(input: {
  operator: string
  target: string | null
  taskId: string | null
  result: 'ok' | 'failed'
  detail: string
}): void {
  recordAudit({
    action: 'assistant.handoff_send',
    source: 'assistant',
    target: input.target,
    detail: redactSecrets(
      `operator=${input.operator}; task=${input.taskId ?? 'none'}; ${input.detail}`,
    ),
    result: input.result,
    at: new Date().toISOString(),
  })
}

/**
 * Resolve candidate T3 threads for a task and build the confirmation draft.
 * Read-only: no external send, no library mutation.
 */
export async function handoffTargets(
  app: TinyApp,
  params: HandoffTargetsParams = {},
  options?: HandoffOptions,
): Promise<HandoffTargetsResult> {
  const library = await currentLibrary()
  const resolved = resolveHandoffContext(library, params ?? {})
  if (!resolved.ok) return { ok: false, code: resolved.code, error: resolved.error }
  const { context } = resolved
  const result = await serviceFor(app, options).resolveTargetThread({
    todoProject: context.todoProject,
    taskIds: [context.task.id],
    hint: targetHint(context, params ?? {}),
  })
  if (!result.ok) {
    return {
      ok: false,
      code: result.code,
      error: redactSecrets(result.message),
      draft: context.draft,
    }
  }
  if (result.match === 'single') {
    return {
      ok: true,
      match: 'single',
      thread: candidateOf(result.thread),
      candidates: result.candidates.map(candidateOf),
      projectIds: result.projectIds,
      draft: context.draft,
    }
  }
  return {
    ok: true,
    match: 'multiple',
    candidates: result.candidates.map(candidateOf),
    projectIds: result.projectIds,
    draft: context.draft,
  }
}

/**
 * Explicitly confirmed external send. Without `confirm: true` this returns
 * `confirmation_required` before any T3 call or audit row.
 */
export async function sendHandoff(
  app: TinyApp,
  params: HandoffSendParams = {},
  options?: HandoffOptions,
): Promise<HandoffSendResult> {
  if (params?.confirm !== true) {
    return {
      ok: false,
      code: 'confirmation_required',
      error: 'Confirm before sending to T3 Code.',
    }
  }
  const library = await currentLibrary()
  const resolved = resolveHandoffContext(library, params ?? {})
  if (!resolved.ok) return { ok: false, code: resolved.code, error: resolved.error }
  const { context } = resolved
  const threadId = typeof params?.threadId === 'string' ? params.threadId.trim() : ''
  if (!threadId) {
    return { ok: false, code: 'no_match', error: 'Choose a T3 thread first.', draft: context.draft }
  }
  const service = serviceFor(app, options)
  const operator = await operatorLabel()

  // The picked thread must still be one of the candidates for this context;
  // the backend never guesses or accepts an unrelated thread id.
  const lookup = await service.resolveTargetThread({
    todoProject: context.todoProject,
    taskIds: [context.task.id],
    hint: targetHint(context, params),
  })
  if (!lookup.ok) {
    auditSend({
      operator,
      target: threadId,
      taskId: context.task.id,
      result: 'failed',
      detail: `code=${lookup.code}`,
    })
    return {
      ok: false,
      code: lookup.code,
      error: redactSecrets(lookup.message),
      draft: context.draft,
    }
  }
  const candidates = lookup.candidates
  const picked = candidates.find((thread) => thread.threadId === threadId)
  if (!picked) {
    auditSend({
      operator,
      target: threadId,
      taskId: context.task.id,
      result: 'failed',
      detail: 'code=no_match',
    })
    return {
      ok: false,
      code: 'no_match',
      error: 'The chosen T3 thread is not a candidate for this to-do anymore.',
      draft: context.draft,
      candidates: candidates.map(candidateOf),
    }
  }

  const mode = params.mode ?? 'auto'
  const sent = await service.sendThread({
    threadId: picked.threadId,
    environmentId: params.environmentId?.trim() || undefined,
    message: context.draft.prompt,
    mode,
    clientRequestId: createId('handoff'),
  })
  if (!sent.ok) {
    auditSend({
      operator,
      target: picked.threadId,
      taskId: context.task.id,
      result: 'failed',
      detail: `code=${sent.code}`,
    })
    return {
      ok: false,
      code: sent.code,
      error: redactSecrets(sent.message),
      draft: context.draft,
    }
  }
  const receipt: HandoffSendReceipt = {
    threadId: sent.threadId,
    delivery: sent.delivery,
  }
  if (sent.link) receipt.link = sent.link
  if (sent.messageId) receipt.messageId = sent.messageId
  if (sent.runId) receipt.runId = sent.runId
  if (sent.taskId) receipt.taskId = sent.taskId
  if (sent.status) receipt.status = sent.status
  auditSend({
    operator,
    target: picked.threadId,
    taskId: context.task.id,
    result: 'ok',
    detail: `code=ok; delivery=${receipt.delivery}; via=t3`,
  })
  return { ok: true, draft: context.draft, receipt }
}

function receiptItemText(item: T3ThreadReadItem): HandoffReceiptItem {
  const next: HandoffReceiptItem = {}
  if (item.id) next.id = item.id
  if (item.kind) next.kind = item.kind
  if (item.role) next.role = item.role
  if (item.text) next.text = item.text.slice(0, 2000)
  if (typeof item.position === 'number') next.position = item.position
  if (item.at) next.at = item.at
  return next
}

/**
 * Optional receipt follow-up: wait for the thread run and attach its latest
 * messages. Read-only; callers poll only on explicit user action.
 */
export async function handoffReceipt(
  app: TinyApp,
  params: HandoffReceiptParams = {},
  options?: HandoffOptions,
): Promise<HandoffReceiptResult> {
  const threadId = typeof params?.threadId === 'string' ? params.threadId.trim() : ''
  if (!threadId) return { ok: false, code: 'invalid', error: 'threadId is required.' }
  const service = serviceFor(app, options)
  const rawTimeout = params.timeoutMs
  const timeoutMs =
    typeof rawTimeout === 'number' && Number.isFinite(rawTimeout) && rawTimeout > 0
      ? Math.min(45_000, Math.round(rawTimeout))
      : 15_000
  const waited = await service.waitThread({
    threadId,
    runId: params.runId?.trim() || undefined,
    timeoutMs,
  })
  if (!waited.ok) {
    return { ok: false, code: waited.code, error: redactSecrets(waited.message) }
  }
  const receipt: HandoffReceipt = {
    threadId: waited.threadId,
    timedOut: waited.timedOut,
  }
  if (waited.runId) receipt.runId = waited.runId
  if (waited.status) receipt.status = waited.status
  if (waited.link) receipt.link = waited.link
  if (typeof waited.output === 'string') receipt.output = waited.output.slice(0, 2000)
  if (!receipt.output) {
    const read = await service.readThread({ threadId, view: 'messages', limit: 5 })
    if (read.ok) {
      receipt.items = read.items.slice(0, 5).map(receiptItemText)
    }
  }
  return { ok: true, receipt }
}
