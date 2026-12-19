// Stage 39 — autopilot: drop a card into Doing and the project's pi seat starts.
//
// The binding is per project and lives in the app store (a seat is a local CLI
// plus a local policy — a path or a socket has no meaning on another machine).
//
// What happens on a drop:
//   1. the project must have autopilot switched on;
//   2. the card must not be handed in already (`reviewAt`) and no run for that
//      task may be in flight (single flight, per task *and* per project);
//   3. an `AgentRun` row is written;
//   4. the pi seat answers; on `done` the run is closed and the card is handed
//      in for review instead of jumping to Done.
//
// A permission request during the run is *not* auto-answered: the gate keeps the
// human in charge, and the toast tells them where to click.
import { store } from '@/store'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions, type AutopilotLive } from '@/store/uiSlice'
import { selectLanguage, selectProjectById, selectTaskById } from '@/store/selectors'
import { makeAgentRun } from '@/lib/tasks'
import { onSeatEvent, respondSeat, seatRunManifest, sendSeatMessage, stopSeat } from '@/lib/seatChat'
import { normalizeRunManifest, mergeManifestIntoVerification } from '@/shared/runManifest'
import { call, isDesktop } from '@/lib/bridge'
import { seatPolicies } from '@/lib/seats'
import { notifyAgentEvent } from '@/lib/notifications'
import { offerRunSuggestion } from '@/lib/proactive'
import { threadKeyFor, threadKeyWithSeat } from '@/shared/seatChat'
import type { AgentRun, Project } from '@/shared/types'
import { taskUri } from '@/shared/uri'
import { buildDispatchPrompt, type DispatchTask } from '@/shared/dispatch'
import type { ProjectDocs } from '@/shared/docs'
import { fetchProjectDocs } from '@/lib/projectApi'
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

/** Project binding: pi agent, with an optional custom opening prompt. */
export interface AutopilotConfig {
  prompt: string
}

export const AUTOPILOT_QUEUE_LIMIT = DEFAULT_QUEUE_LIMIT

/** The scheduling decision for a card that just landed in Doing. */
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
    // Legacy blobs carried `seat` or `executor`; only the pi seat is valid now.
    if (typeof source.executor === 'string' && source.executor !== 'seat:pi') continue
    if (typeof source.executor !== 'string' && source.seat !== undefined && source.seat !== 'pi') continue
    configs[projectId] = {
      prompt: typeof source.prompt === 'string' ? source.prompt : '',
    }
  }
  store.dispatch(uiActions.setAutopilotConfigs({ ...configs }))
}

/** A run cannot survive the page reloading: mark it interrupted instead of blocking forever. */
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

/** Sweep a `running` row whose terminal event never arrived. */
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

/** Persist the binding (app store: the pi seat is machine-local, like its policy). */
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

/** The display label of a project's binding: always the pi seat. */
export function autopilotLabel(projectId: string | null | undefined): string | null {
  return autopilotFor(projectId) ? 'pi' : null
}

/** Edit the project-level prompt only. Empty = use the default template. */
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

/** Stage 81 — human interventions recorded on a card, oldest → newest. */
function interventionSummaries(taskId: string): string[] {
  return Object.values(state().entities.resolutions.entities)
    .filter(
      (record): record is NonNullable<typeof record> =>
        Boolean(record) &&
        !record!.deletedAt &&
        record!.kind === 'human-intervention' &&
        record!.taskId === taskId,
    )
    .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt))
    .map((record) => {
      const item = record.intervention
      const intent = item?.intent || record.note
      return item ? `${item.target}: ${intent}` : intent
    })
    .filter(Boolean)
}

function tr(key: MessageKey, vars?: Vars): string {
  return translate(selectLanguage(state()), key, vars)
}

let mirroredRunning = ''
let mirroredQueue = ''
const liveByProject = new Map<string, AutopilotLive>()

function publishLive(projectId: string, next: AutopilotLive | null): void {
  if (next) liveByProject.set(projectId, next)
  else liveByProject.delete(projectId)
  store.dispatch(uiActions.patchAutopilotLive({ projectId, live: next }))
}

function bubble(task: { id: string; title: string }, ok: boolean): void {
  store.dispatch(uiActions.setAutopilotBubble({ taskId: task.id, title: task.title, ok }))
}

function failLive(taskId: string, error: string | null): void {
  store.dispatch(uiActions.setAutopilotFailure({ taskId, error }))
}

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

async function pump(projectId: string): Promise<void> {
  while (!running.has(projectId)) {
    const ids = queues.get(projectId)
    if (!ids || ids.length === 0) return
    const next = ids.shift()
    if (!next) return
    if (ids.length === 0) queues.delete(projectId)
    syncAutopilotUi()
    const started = await maybeStartAutopilot(next)
    if (started) return
  }
}

/** Stop the running run of one project; the next queued card starts on its own. */
export function stopAutopilot(projectId: string): boolean {
  const run = running.get(projectId)
  if (!run) return false
  if (run.threadKey) void stopSeat(run.threadKey)
  return true
}

function handIn(taskId: string): void {
  store.dispatch(entitiesActions.taskReviewRequested(taskId))
}

/** Called right after a card's stage changes. Returns the run id when a run started. */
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
  // Stage 56 — 统一项目策略：一个项目一档 approval / verification，派单时按它算 guardrails
  const policyPrefs = await seatPolicies()
  const guardrails = guardrailsFor({
    backend: 'pi',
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
  const rules = await projectRules(project)
  const prompt = buildDispatchPrompt({
    uri,
    task,
    rules,
    customPrompt: config.prompt,
    interventions: interventionSummaries(task.id),
  })
  const label = 'pi'
  const threadKey = threadKeyWithSeat(
    threadKeyFor({ taskId: task.id, projectId: project.id }),
    'pi',
  )

  const run = makeAgentRun({
    agentName: label,
    modelId: label,
    taskId: task.id,
    projectId: project.id,
    prompt,
    status: 'running',
  })
  store.dispatch(entitiesActions.runStarted(run))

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
    backend: 'pi',
    cwd: project.repo.target,
    text: prompt,
    projectId: project.id,
    isolate: true,
    label: task.title,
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
  const workspace = result.workspace ?? null
  if (workspace?.mode === 'worktree') {
    store.dispatch(
      entitiesActions.taskUpdated({
        id: task.id,
        patch: {
          branch: workspace.branch ?? task.branch,
          worktree: workspace.path || task.worktree,
        },
      }),
    )
    publishLive(project.id, {
      taskId: task.id,
      executor: label,
      startedAt,
      workspace: { path: workspace.path, branch: workspace.branch },
    })
  }
  const trackedTools: { name: string; status: 'start' | 'end' | 'error' }[] = []
  let text = ''
  const finish = (
    ok: boolean,
    finalText: string,
    error?: string,
    tools: { name: string; status: 'start' | 'end' | 'error' }[] = trackedTools,
  ) => {
    running.delete(project.id)
    runningTasks.delete(task.id)
    syncAutopilotUi()
    publishLive(project.id, null)
    failLive(task.id, ok ? null : (error ?? '?'))
    const finishRun = async () => {
      let verificationPatch: Partial<AgentRun> = {}
      try {
        const raw = await seatRunManifest({
          runId,
          cwd: workspace?.mode === 'worktree' ? workspace.path : (project.repo?.target ?? ''),
          tools,
          ok,
        })
        const manifest = normalizeRunManifest(raw)
        if (manifest) {
          const current = state().entities.agentRuns.entities[run.id]
          verificationPatch = {
            verification: mergeManifestIntoVerification(
              current?.verification ?? null,
              manifest,
            ),
          }
        }
      } catch {
        // auto evidence is best-effort; never block run completion
      }
      store.dispatch(
        entitiesActions.runFinished({
          id: run.id,
          patch: {
            status: ok ? 'ok' : 'error',
            error: error ?? '',
            output: finalText,
            finishedAt: new Date().toISOString(),
            durationMs: Date.now() - startedAt,
            ...verificationPatch,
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
    void finishRun()
  }

  const unsubscribe = onSeatEvent((event) => {
    if (event.runId !== runId) return
    if (event.kind === 'delta') {
      text += event.text
      return
    }
    if (event.kind === 'tool') {
      trackedTools.push({ name: event.name, status: event.status })
      return
    }
    if (event.kind === 'status') return
    if (event.kind === 'permission') {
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
      finish(false, text, event.message)
      return
    }
    if (event.kind === 'done') {
      unsubscribe()
      const answer = (event.text || text).trim()
      const tools =
        event.tools.length > 0
          ? event.tools.map((item) => ({ name: item.name, status: item.status }))
          : trackedTools
      finish(true, answer, undefined, tools)
    }
  })

  return runId
}

export type { AgentRun }
