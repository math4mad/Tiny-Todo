// Stage 39 — autopilot: drop a card into Doing and the project's seat starts.
//
// The binding is per project and lives in the app store (a seat is a local CLI
// plus a local policy — a path or a socket has no meaning on another machine).
//
// What happens on a drop:
//   1. the project must have an autopilot seat and the switch on;
//   2. the card must not be handed in already (`reviewAt`) and no run for that
//      task may be in flight (single flight, per task *and* per project);
//   3. a user message + an `AgentRun` are written, so the task chat shows what
//      was asked and Agent Academy shows the run;
//   4. the seat answers (streaming into the task chat); on `done` the reply is
//      written as a chat message, the run is closed, and the card is handed in
//      for review instead of jumping to Done.
//
// A permission request during the run is *not* auto-answered: the gate keeps the
// human in charge, and the toast tells them where to click.
import { store } from '@/store'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions, type AutopilotLive } from '@/store/uiSlice'
import { selectLanguage, selectProjectById, selectTaskById } from '@/store/selectors'
import { makeAgentRun, makeChatMessage } from '@/lib/tasks'
import { onSeatEvent, respondSeat, sendSeatMessage, stopSeat } from '@/lib/seatChat'
import { call, isDesktop } from '@/lib/bridge'
import { seatPolicies } from '@/lib/seats'
import { notifyAgentEvent } from '@/lib/notifications'
import { offerRunSuggestion } from '@/lib/proactive'
import { threadKeyFor, threadKeyWithSeat } from '@/shared/seatChat'
import { executorId, parseExecutorId } from '@/shared/executor'
import type { ExecutionBackendId } from '@/shared/execution'
import type { AgentRun } from '@/shared/types'
import type { SeatId } from '@/shared/seats'
import { taskUri } from '@/shared/uri'
import { buildDispatchPrompt, type DispatchTask } from '@/shared/dispatch'
import type { ProjectDocs } from '@/shared/docs'
import { fetchProjectDocs } from '@/lib/projectApi'
import type { Project } from '@/shared/types'
import { translate, type MessageKey, type Vars } from '@/i18n/translations'
import {
  DEFAULT_QUEUE_LIMIT,
  SEAT_RUN_STALE_MS,
  decideAutopilotDrop,
  guardrailsFor,
  interruptedPatch,
  isStaleRunning,
} from '@/shared/execution'
import type { RootState } from '@/store'

/**
 * Stage 41 — the binding is an *executor*, not a seat: `seat:pi` or
 * `agent:agent_x`. A seat brings its own tools and session; an agent is one
 * gateway call. Everything downstream (guardrails, decision, queue) is shared.
 */
export interface AutopilotConfig {
  /** `seat:pi` / `seat:opencode` / `agent:<AgentProfile.id>` */
  executor: string
  prompt: string
}

/**
 * How many cards may wait behind a project's running run before new drops are
 * refused. The number lives in the shared execution guardrails (Stage 40).
 */
export const AUTOPILOT_QUEUE_LIMIT = DEFAULT_QUEUE_LIMIT

/**
 * The scheduling decision for a card that just landed in Doing. Pure so the
 * queue rules can be unit-tested without a running store or CLI.
 */
export function decideAutopilot(flags: {
  taskRunning: boolean
  taskQueued: boolean
  projectRunning: boolean
  queueLength: number
  limit: number
}): 'start' | 'queue' | 'drop' | 'skip' {
  return decideAutopilotDrop(
    {
      taskRunning: flags.taskRunning,
      taskQueued: flags.taskQueued,
      projectRunning: flags.projectRunning ? 1 : 0,
      projectQueued: flags.queueLength,
    },
    { ...guardrailsFor({ backend: 'pi', queueLimit: flags.limit }) },
  )
}

/** projectId → what to run when a card lands in Doing */
let configs: Record<string, AutopilotConfig> = {}
const running = new Map<string, { taskId: string; threadKey: string }>() // projectId → run in flight
const runningTasks = new Set<string>() // task ids with a run in flight
const queues = new Map<string, string[]>() // projectId → queued task ids (FIFO)

export function loadAutopilot(saved: unknown): void {
  configs = {}
  if (!saved || typeof saved !== 'object') {
    store.dispatch(uiActions.setAutopilotConfigs({}))
    return
  }
  for (const [projectId, value] of Object.entries(saved as Record<string, unknown>)) {
    if (!projectId || !value || typeof value !== 'object') continue
    const source = value as Record<string, unknown>
    // Stage 41 renamed `seat` to `executor`; an old blob still loads.
    const legacy = source.seat === 'pi' || source.seat === 'opencode' ? `seat:${source.seat}` : null
    const executor = typeof source.executor === 'string' ? source.executor : legacy
    if (!parseExecutorId(executor)) continue
    configs[projectId] = {
      executor: executor as string,
      prompt: typeof source.prompt === 'string' ? source.prompt : '',
    }
  }
  // Stage 44 — React reads the binding from the store, not from this closure.
  store.dispatch(uiActions.setAutopilotConfigs({ ...configs }))
}

/** The backend an executor id maps to, for guardrails and the run row. */
function backendOf(executor: string): ExecutionBackendId | null {
  const ref = parseExecutorId(executor)
  if (!ref) return null
  return ref.kind === 'seat' ? (ref.target as ExecutionBackendId) : 'agent'
}

/**
 * A run cannot survive the page reloading (its event listener is gone), so a
 * `running` row found at boot is a lie: mark it interrupted instead of blocking
 * that card's autopilot forever.
 */
export function markInterruptedRuns(): number {
  const snapshot = state()
  let count = 0
  for (const run of Object.values(snapshot.entities.agentRuns.entities)) {
    if (!isStaleRunning(run)) continue
    store.dispatch(
      entitiesActions.runFinished({ id: run.id, patch: interruptedPatch(new Date().toISOString()) }),
    )
    count += 1
  }
  return count
}

/**
 * A run whose terminal event never reached the page (IPC hiccup, listener
 * registered too late, process gone) stays `running` and blocks the project's
 * autopilot. After the backend's own timeout plus a grace period it cannot
 * still be alive, so the page sweeps it to `interrupted` — no reload needed.
 */
export function markStaleRuns(now = Date.now()): number {
  const snapshot = state()
  let count = 0
  for (const run of Object.values(snapshot.entities.agentRuns.entities)) {
    if (!run || run.deletedAt || run.status !== 'running') continue
    const started = Date.parse(run.startedAt)
    if (!Number.isFinite(started) || now - started < SEAT_RUN_STALE_MS) continue
    store.dispatch(
      entitiesActions.runFinished({
        id: run.id,
        patch: interruptedPatch(new Date(now).toISOString()),
      }),
    )
    count += 1
  }
  return count
}

export function autopilotConfigs(): Record<string, AutopilotConfig> {
  return { ...configs }
}

/** Persist the binding (app store: a seat is machine-local, like its policy). */
export async function saveAutopilot(projectId: string, config: AutopilotConfig | null): Promise<void> {
  if (config) configs[projectId] = config
  else delete configs[projectId]
  store.dispatch(uiActions.patchAutopilotConfig({ projectId, config: config ? { ...config } : null }))
  try {
    const { call, isDesktop } = await import('./bridge')
    if (isDesktop) await call('autopilot:set', { configs })
  } catch {
    // the in-memory map stays authoritative for this run
  }
}

export function autopilotFor(projectId: string | null | undefined): AutopilotConfig | null {
  if (!projectId) return null
  return configs[projectId] ?? null
}

/**
 * The display label of a project's binding: `pi` for a seat, the agent's name
 * for an agent. Falls back to the raw target when the agent is gone.
 */
export function autopilotLabel(projectId: string | null | undefined): string | null {
  const config = autopilotFor(projectId)
  const ref = parseExecutorId(config?.executor)
  if (!ref) return null
  if (ref.kind === 'seat') return ref.target
  const snapshot = state()
  return snapshot.entities.agents.entities[ref.target]?.name ?? ref.target
}

/**
 * Edit the project-level prompt only. An empty string is meaningful: it means
 * "use the default for-agents template", so it is stored as-is.
 */
export async function setAutopilotPrompt(
  projectId: string,
  prompt: string,
): Promise<AutopilotConfig | null> {
  const current = configs[projectId]
  if (!current) return null
  const next = { ...current, prompt: prompt.trim() }
  await saveAutopilot(projectId, next)
  return next
}

/** Stage 57 — 默认派单模板：由卡片生成目标 / 验收标准 / 项目规则 / 退回原因。 */
export function defaultPrompt(uri: string, task?: DispatchTask, rules?: string | null): string {
  return buildDispatchPrompt({
    uri,
    task: task ?? { title: '', notes: '', checklist: [], reviewNote: '' },
    rules,
  })
}

/** 项目规则来自 AGENTS.MD（后端截断），读不到时退回默认指引。 */
async function projectRules(project: Project): Promise<string | null> {
  if (project.repo?.kind !== 'local' || !project.repo.target) return null
  try {
    const docs = isDesktop
      ? await call<ProjectDocs>('project:docs', { repo: project.repo })
      : await fetchProjectDocs(project.repo)
    return docs.agents?.text ?? null
  } catch {
    return null
  }
}

function state(): RootState {
  return store.getState() as RootState
}

/** Toast text outside React: the language comes from the UI slice. */
function tr(key: MessageKey, vars?: Vars): string {
  return translate(selectLanguage(state()), key, vars)
}

/** What was last mirrored into the UI slice, so an unchanged map is not re-dispatched. */
let mirroredRunning = ''
let mirroredQueue = ''

/**
 * Stage 44 — the live line each project's card shows, kept outside React and
 * mirrored into `ui.autopilotLive` so the board re-renders while the card is
 * still in Doing. Only one run per project exists, so a map keyed by project
 * is enough.
 */
const liveByProject = new Map<string, AutopilotLive>()

function publishLive(projectId: string, next: AutopilotLive | null): void {
  if (next) liveByProject.set(projectId, next)
  else liveByProject.delete(projectId)
  store.dispatch(uiActions.patchAutopilotLive({ projectId, live: next }))
}

/** Stage 46 — tell the dock which card just landed, so it can speak up. */
function bubble(task: { id: string; title: string }, ok: boolean): void {
  store.dispatch(uiActions.setAutopilotBubble({ taskId: task.id, title: task.title, ok }))
}

function failLive(taskId: string, error: string | null): void {
  store.dispatch(uiActions.setAutopilotFailure({ taskId, error }))
}

/** Mirror the runtime run/queue maps into the UI slice so cards and the header react. */
function syncAutopilotUi(): void {
  const runningMirror: Record<string, string> = {}
  for (const [projectId, run] of running) runningMirror[projectId] = run.taskId
  const runningJson = JSON.stringify(runningMirror)
  if (runningJson !== mirroredRunning) {
    mirroredRunning = runningJson
    store.dispatch(uiActions.setAutopilotRunning(runningMirror))
  }
  const queueMirror: Record<string, string[]> = {}
  for (const [projectId, ids] of queues) if (ids.length > 0) queueMirror[projectId] = [...ids]
  const queueJson = JSON.stringify(queueMirror)
  if (queueJson !== mirroredQueue) {
    mirroredQueue = queueJson
    store.dispatch(uiActions.setAutopilotQueue(queueMirror))
  }
}

/** Start the next queued card for a project whose run just finished (or failed). */
async function pump(projectId: string): Promise<void> {
  while (!running.has(projectId)) {
    const ids = queues.get(projectId)
    if (!ids || ids.length === 0) return
    const next = ids.shift()
    if (!next) return
    if (ids.length === 0) queues.delete(projectId)
    syncAutopilotUi()
    // `maybeStartAutopilot` returns null when the card is no longer startable
    // (moved out of Doing, deleted, or the seat refused to start) — skip it.
    const started = await maybeStartAutopilot(next)
    if (started) return
  }
}

/** Stop the running run of one project; the next queued card starts on its own. */
export function stopAutopilot(projectId: string): boolean {
  const run = running.get(projectId)
  if (!run) return false
  // Only a seat has a process to close; an agent call runs to completion.
  if (run.threadKey) void stopSeat(run.threadKey)
  return true
}

/** Handed in, not done: the card moves to the Doing column's review half. */
function handIn(taskId: string): void {
  store.dispatch(entitiesActions.taskReviewRequested(taskId))
}

/**
 * Stage 41 — run an *agent* executor on a card.
 *
 * Unlike a seat, the agent backend writes its own `AgentRun` rows (Stage 11), so
 * this path only mirrors the running state for the UI, posts the prompt, and
 * turns the returned run into the same chat answer + review hand-off the seat
 * path produces. A model call cannot be cancelled mid-flight, so `running` is
 * cleared when the promise settles and nowhere earlier.
 */
async function startAgentExecutor(input: {
  project: { id: string; title: string; repo: { kind: string; target: string } | null }
  task: { id: string; title: string }
  agentId: string
  prompt: string
  label: string
}): Promise<string | null> {
  const { project, task, agentId, prompt, label } = input
  store.dispatch(
    entitiesActions.chatMessageCreated(
      makeChatMessage({
        taskId: task.id,
        projectId: project.id,
        content: prompt,
        meta: { executor: executorId({ kind: 'agent', target: agentId }) },
      }),
    ),
  )
  running.set(project.id, { taskId: task.id, threadKey: '' })
  runningTasks.add(task.id)
  syncAutopilotUi()
  const startedAt = Date.now()
  failLive(task.id, null)
  publishLive(project.id, {
    taskId: task.id,
    executor: label,
    startedAt,
  })

  let row: AgentRun | null = null
  let error = ''
  try {
    const result = await call<{ runs: AgentRun[]; skipped: { agentId: string; errorCode: string }[] }>(
      'agents:dispatch',
      { agentIds: [agentId], prompt, taskId: task.id, projectId: project.id },
    )
    row = result?.runs?.[0] ?? null
    const skip = result?.skipped?.find((item) => item.agentId === agentId)
    if (skip) error = skip.errorCode
    else if (!row) error = 'NO_RUN'
    else if (row.status !== 'ok') error = row.error || row.errorCode || 'MODEL_CALL_FAILED'
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught)
  }

  running.delete(project.id)
  runningTasks.delete(task.id)
  syncAutopilotUi()
  publishLive(project.id, null)

  if (error || !row) {
    failLive(task.id, error || 'NO_RUN')
    bubble(task, false)
    store.dispatch(uiActions.showToast({ message: tr('autopilot.failed', { error: error || '?' }) }))
    void notifyAgentEvent({
      kind: 'failed',
      taskId: task.id,
      taskTitle: task.title,
      projectTitle: project.title,
      detail: error || 'NO_RUN',
    })
    offerRunSuggestion({ kind: 'failed', task, project, error: error || 'NO_RUN' })
    void pump(project.id)
    return null
  }

  const answer = row.output.trim()
  if (answer) {
    store.dispatch(
      entitiesActions.chatMessageCreated(
        makeChatMessage({
          taskId: task.id,
          projectId: project.id,
          sender: 'agent',
          agentName: label,
          content: answer,
          meta: { executor: executorId({ kind: 'agent', target: agentId }), runId: row.id },
        }),
      ),
    )
  }
  handIn(task.id)
  bubble(task, true)
  store.dispatch(uiActions.showToast({ message: tr('autopilot.done', { executor: label }) }))
  void notifyAgentEvent({
    kind: 'done',
    taskId: task.id,
    taskTitle: task.title,
    projectTitle: project.title,
  })
  offerRunSuggestion({ kind: 'done', task, project })
  void pump(project.id)
  // The page never created this run row, so its id is all the caller gets.
  void startedAt
  return row.id
}

/**
 * Called right after a card's stage changes. Returns the run id when a run was
 * started, so the caller can toast something useful.
 */
export async function maybeStartAutopilot(taskId: string): Promise<string | null> {
  const snapshot = state()
  const task = selectTaskById(snapshot, taskId)
  if (!task || task.deletedAt || task.stage !== 'doing') return null
  if (task.reviewAt) return null
  const project = task.projectId ? selectProjectById(snapshot, task.projectId) : null
  const config = autopilotFor(project?.id)
  if (!config) return null
  if (!project || project.repo?.kind !== 'local' || !project.repo.target) return null

  const queue = queues.get(project.id)
  const backend = backendOf(config.executor)
  if (!backend) return null
  // Stage 56 — 统一项目策略：一个项目一档 approval / verification，派单时按它算 guardrails
  const policyPrefs = await seatPolicies()
  const guardrails = guardrailsFor({
    backend,
    projectId: project.id,
    approval: policyPrefs?.policies,
    projectPolicies: policyPrefs?.projectPolicies,
    projectPolicy: policyPrefs?.projectPolicy,
  })
  const leftover = Object.values(snapshot.entities.agentRuns.entities).some(
    (run) => isStaleRunning(run) && run?.taskId === task.id,
  )
  const decision = decideAutopilotDrop(
    {
      taskRunning: runningTasks.has(task.id) || leftover,
      taskQueued: queue?.includes(task.id) ?? false,
      projectRunning: running.has(project.id) ? 1 : 0,
      projectQueued: queue?.length ?? 0,
    },
    guardrails,
  )

  if (decision === 'skip') return null
  if (decision === 'drop') {
    store.dispatch(
      uiActions.showToast({ message: tr('autopilot.queueFull', { limit: guardrails.concurrency.queueLimit }) }),
    )
    return null
  }
  if (decision === 'queue') {
    queues.set(project.id, [...(queue ?? []), task.id])
    syncAutopilotUi()
    store.dispatch(uiActions.showToast({ message: tr('autopilot.queued') }))
    return null
  }

  const uri = taskUri(project, task.id)
  // Stage 57 — 派单 prompt 由卡片生成：目标 + 验收标准 + 项目规则 + 上次退回原因。
  // 自定义 prompt 仍可覆盖开场话术，但卡片上下文始终跟着走。
  const rules = await projectRules(project)
  const prompt = buildDispatchPrompt({ uri, task, rules, customPrompt: config.prompt })
  const ref = parseExecutorId(config.executor)
  if (!ref) return null
  const agent = ref.kind === 'agent' ? snapshot.entities.agents.entities[ref.target] : undefined
  const label = ref.kind === 'seat' ? ref.target : (agent?.name ?? ref.target)

  if (ref.kind === 'agent') {
    return startAgentExecutor({ project, task, agentId: ref.target, prompt, label })
  }

  const threadKey = threadKeyWithSeat(
    threadKeyFor({ taskId: task.id, projectId: project.id }),
    ref.target as SeatId,
  )

  const run = makeAgentRun({
    agentName: label,
    modelId: label,
    role: 'worker',
    taskType: 'coding',
    taskId: task.id,
    projectId: project.id,
    prompt,
    status: 'running',
  })
  store.dispatch(entitiesActions.runStarted(run))
  store.dispatch(
    entitiesActions.chatMessageCreated(
      makeChatMessage({
        taskId: task.id,
        projectId: project.id,
        content: prompt,
        meta: { executor: config.executor },
      }),
    ),
  )

  running.set(project.id, { taskId: task.id, threadKey })
  runningTasks.add(task.id)
  syncAutopilotUi()
  const startedAt = Date.now()
  failLive(task.id, null)
  publishLive(project.id, {
    taskId: task.id,
    executor: label,
    startedAt,
  })

  const result = await sendSeatMessage({
    threadKey,
    backend: ref.target as SeatId,
    cwd: project.repo.target,
    text: prompt,
    projectId: project.id,
  })

  if (!result.ok || !result.runId) {
    running.delete(project.id)
    runningTasks.delete(task.id)
    syncAutopilotUi()
    publishLive(project.id, null)
    failLive(task.id, result.error ?? 'seat did not start')
    bubble(task, false)
    store.dispatch(
      entitiesActions.runFinished({
        id: run.id,
        patch: {
          status: 'error',
          error: result.error ?? 'seat did not start',
          finishedAt: new Date().toISOString(),
          durationMs: Date.now() - startedAt,
        },
      }),
    )
    store.dispatch(
      uiActions.showToast({
        message: tr('autopilot.failed', { error: result.error ?? '?' }),
      }),
    )
    void notifyAgentEvent({
      kind: 'failed',
      taskId: task.id,
      taskTitle: task.title,
      projectTitle: project.title,
      detail: result.error ?? 'seat did not start',
    })
    offerRunSuggestion({ kind: 'failed', task, project, error: result.error ?? 'seat did not start' })
    return null
  }

  const runId = result.runId
  let text = ''
  const finish = (ok: boolean, error?: string) => {
    running.delete(project.id)
    runningTasks.delete(task.id)
    syncAutopilotUi()
    publishLive(project.id, null)
    failLive(task.id, ok ? null : (error ?? '?'))
    store.dispatch(
      entitiesActions.runFinished({
        id: run.id,
        patch: {
          status: ok ? 'ok' : 'error',
          error: error ?? '',
          output: text,
          finishedAt: new Date().toISOString(),
          durationMs: Date.now() - startedAt,
        },
      }),
    )
    bubble(task, ok)
    if (!ok) {
      store.dispatch(uiActions.showToast({ message: tr('autopilot.failed', { error: error ?? '?' }) }))
      void notifyAgentEvent({
        kind: 'failed',
        taskId: task.id,
        taskTitle: task.title,
        projectTitle: project.title,
        detail: error ?? '?',
      })
      offerRunSuggestion({ kind: 'failed', task, project, error: error ?? '?' })
      void pump(project.id)
      return
    }
    handIn(task.id)
    store.dispatch(uiActions.showToast({ message: tr('autopilot.done', { executor: label }) }))
    void notifyAgentEvent({
      kind: 'done',
      taskId: task.id,
      taskTitle: task.title,
      projectTitle: project.title,
    })
    offerRunSuggestion({ kind: 'done', task, project })
    void pump(project.id)
  }

  const unsubscribe = onSeatEvent((event) => {
    if (event.runId !== runId) return
    if (event.kind === 'delta') {
      text += event.text
      return
    }
    if (event.kind === 'tool' || event.kind === 'status') return
    if (event.kind === 'permission') {
      // The run is not rendered in a chat bubble, so ask with the native panel:
      // the gate stays with the human, and the run never hangs on a click that
      // has nowhere to happen.
      store.dispatch(uiActions.showToast({ message: tr('autopilot.permission', { executor: label }) }))
      void notifyAgentEvent({
        kind: 'confirm',
        taskId: task.id,
        taskTitle: task.title,
        projectTitle: project.title,
        detail: event.title,
      })
      void tiny.dialog
        .confirm(event.title, { detail: event.message })
        .then((allow) => respondSeat(threadKey, event.requestId, allow))
        .catch(() => respondSeat(threadKey, event.requestId, false))
      return
    }
    if (event.kind === 'error') {
      unsubscribe()
      finish(false, event.message)
      return
    }
    if (event.kind === 'done') {
      unsubscribe()
      const answer = (event.text || text).trim()
      if (answer) {
        store.dispatch(
          entitiesActions.chatMessageCreated(
            makeChatMessage({
              taskId: task.id,
              projectId: project.id,
              sender: 'agent',
              agentName: label,
              content: answer,
              meta: { executor: config.executor, sessionId: event.sessionId ?? undefined },
            }),
          ),
        )
      }
      text = answer
      finish(true)
    }
  })

  return runId
}
