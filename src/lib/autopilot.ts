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
import { uiActions } from '@/store/uiSlice'
import { selectLanguage, selectProjectById, selectTaskById } from '@/store/selectors'
import { makeAgentRun, makeChatMessage } from '@/lib/tasks'
import { onSeatEvent, respondSeat, sendSeatMessage, stopSeat } from '@/lib/seatChat'
import { threadKeyFor, threadKeyWithSeat } from '@/shared/seatChat'
import type { SeatId } from '@/shared/seats'
import { taskUri } from '@/shared/uri'
import { translate, type MessageKey, type Vars } from '@/i18n/translations'
import {
  DEFAULT_QUEUE_LIMIT,
  decideAutopilotDrop,
  guardrailsFor,
  interruptedPatch,
  isStaleRunning,
} from '@/shared/execution'
import type { RootState } from '@/store'

export interface AutopilotConfig {
  seat: SeatId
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
  if (!saved || typeof saved !== 'object') return
  for (const [projectId, value] of Object.entries(saved as Record<string, unknown>)) {
    if (!projectId || !value || typeof value !== 'object') continue
    const source = value as Record<string, unknown>
    const seat = source.seat === 'opencode' ? 'opencode' : source.seat === 'pi' ? 'pi' : null
    if (!seat) continue
    configs[projectId] = {
      seat,
      prompt: typeof source.prompt === 'string' ? source.prompt : '',
    }
  }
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

export function autopilotConfigs(): Record<string, AutopilotConfig> {
  return { ...configs }
}

/** Persist the binding (app store: a seat is machine-local, like its policy). */
export async function saveAutopilot(projectId: string, config: AutopilotConfig | null): Promise<void> {
  if (config) configs[projectId] = config
  else delete configs[projectId]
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

/** Default prompt: enough context for a CLI agent to start without guessing. */
export function defaultPrompt(uri: string): string {
  return [
    `推进这张卡片：${uri}`,
    '',
    '1. 先读 AGENTS.MD、README.md 和 Stage/init.md（以及最近的 Stage 文档）；',
    '2. 按项目约定做最小的一步改动，能跑就跑一遍测试；',
    '3. 做完把结果写进这张卡片的备注，并在 `update_task` 里写 commit / machine / model；',
    '4. 不确定的地方先问，不要猜。',
  ].join('\n')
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
  void stopSeat(run.threadKey)
  return true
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
  const guardrails = guardrailsFor({ backend: config.seat, projectId: project.id })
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
  const prompt = config.prompt.trim() || defaultPrompt(uri)
  const threadKey = threadKeyWithSeat(
    threadKeyFor({ taskId: task.id, projectId: project.id }),
    config.seat,
  )

  const run = makeAgentRun({
    agentName: config.seat,
    modelId: config.seat,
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
        meta: { seat: config.seat },
      }),
    ),
  )

  running.set(project.id, { taskId: task.id, threadKey })
  runningTasks.add(task.id)
  syncAutopilotUi()
  const startedAt = Date.now()

  const result = await sendSeatMessage({
    threadKey,
    backend: config.seat,
    cwd: project.repo.target,
    text: prompt,
    projectId: project.id,
  })

  if (!result.ok || !result.runId) {
    running.delete(project.id)
    runningTasks.delete(task.id)
    syncAutopilotUi()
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
    return null
  }

  const runId = result.runId
  let text = ''
  const finish = (ok: boolean, error?: string) => {
    running.delete(project.id)
    runningTasks.delete(task.id)
    syncAutopilotUi()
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
    if (!ok) {
      store.dispatch(uiActions.showToast({ message: tr('autopilot.failed', { error: error ?? '?' }) }))
      void pump(project.id)
      return
    }
    // handed in, not done: the card moves to the Doing column's review half
    store.dispatch(entitiesActions.taskReviewRequested(task.id))
    store.dispatch(uiActions.showToast({ message: tr('autopilot.done', { seat: config.seat }) }))
    void pump(project.id)
  }

  const unsubscribe = onSeatEvent((event) => {
    if (event.runId !== runId) return
    if (event.kind === 'delta') {
      text += event.text
      return
    }
    if (event.kind === 'permission') {
      // The run is not rendered in a chat bubble, so ask with the native panel:
      // the gate stays with the human, and the run never hangs on a click that
      // has nowhere to happen.
      store.dispatch(uiActions.showToast({ message: tr('autopilot.permission', { seat: config.seat }) }))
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
              agentName: config.seat,
              content: answer,
              meta: { seat: config.seat, sessionId: event.sessionId ?? undefined },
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
