// P0 — the global assistant's pure contract: bounded context, action
// whitelist, structured answer parsing and library mutations.
//
// The assistant is deliberately *not* a project worker: it only sees a small
// UI context envelope plus a bounded task summary, and it can only propose the
// whitelisted app-level actions below. Project work stays with the pi seat.
import { memoExcerpt } from './library'
import { parseTodoRoute, projectRef, viewUri, buildTodoRouteUri, memoUri, proposalUri, taskUri } from './uri'
import {
  createId,
  type KanbanStage,
  type Library,
  type Memo,
  type Priority,
  type Project,
  type Proposal,
  type Tag,
  type Task,
} from './types'

function localDayKey(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function isDayKeyValue(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false
  const [y, m, d] = key.split('-').map(Number)
  return !Number.isNaN(new Date(y, (m ?? 1) - 1, d ?? 1).getTime())
}

function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number)
  const date = new Date(y, (m ?? 1) - 1, d ?? 1)
  date.setDate(date.getDate() + days)
  return localDayKey(date)
}

export const ASSISTANT_CONTEXT_REF_LIMIT = 8
export const ASSISTANT_ACTION_LIMIT = 12
export const ASSISTANT_REPLY_LIMIT = 4000
export const ASSISTANT_NOTES_LIMIT = 4000
export const ASSISTANT_MEMO_BODY_LIMIT = 8000
export const ASSISTANT_VISIBLE_TASK_LIMIT = 30
export const ASSISTANT_MAX_STEPS = 6

export type AssistantRefKind = 'task' | 'proposal' | 'memo' | 'project'

/** A lightweight reference to an entity mentioned in the assistant context. */
export interface AssistantRef {
  kind: AssistantRefKind
  id: string
  label?: string
  uri?: string
}

export interface AssistantContext {
  at: string
  today: string
  locale: 'en' | 'zh'
  view: { kind: string; id?: string | null }
  projectId: string | null
  selection: AssistantRef | null
  refs: AssistantRef[]
  permissions: { canWrite: boolean; canDelegate: boolean }
}

export interface AssistantContextInput {
  now?: Date
  lang: 'en' | 'zh'
  view: { kind: string; id?: string }
  selectedTaskId?: string | null
  memoId?: string | null
  focusedProposalId?: string | null
  refs?: readonly AssistantRef[]
  projects: readonly Project[]
  tasks: readonly Task[]
  memos?: readonly Memo[]
  proposals?: readonly Proposal[]
  permissions?: Partial<AssistantContext['permissions']>
}

type AnyRecord = Record<string, unknown>

function record(value: unknown): AnyRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as AnyRecord) : null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

function liveTask(list: readonly Task[], id: string | null | undefined): Task | null {
  if (!id) return null
  return list.find((item) => item.id === id && !item.deletedAt) ?? null
}

function liveProject(list: readonly Project[], id: string | null | undefined): Project | null {
  if (!id) return null
  return list.find((item) => item.id === id && !item.deletedAt) ?? null
}

/**
 * Assemble the small automatic context every assistant request carries.
 *
 * Only view, selection, project and explicit reference metadata cross the
 * boundary: no transcripts, no agent run payloads, no provider keys and
 * no task/memo bodies (the backend prompt builder adds bounded details for the
 * current selection only).
 */
export function buildAssistantContext(input: AssistantContextInput): AssistantContext {
  const now = input.now ?? new Date()
  const today = localDayKey(now)
  const tasks = input.tasks ?? []
  const memos = input.memos ?? []
  const projects = input.projects ?? []
  const proposals = input.proposals ?? []
  const viewProjectId =
    input.view.kind === 'project' && typeof input.view.id === 'string' ? input.view.id : null

  const task = liveTask(tasks, input.selectedTaskId)
  const memo = input.memoId ? memos.find((item) => item.id === input.memoId && !item.deletedAt) ?? null : null
  const proposal = input.focusedProposalId
    ? proposals.find((item) => item.id === input.focusedProposalId && !item.deletedAt) ?? null
    : null
  const project = viewProjectId ? liveProject(projects, viewProjectId) : null

  const selection: AssistantRef | null = task
    ? {
        kind: 'task',
        id: task.id,
        label: task.title,
        uri: taskUri(liveProject(projects, task.projectId), task.id),
      }
    : memo
      ? { kind: 'memo', id: memo.id, label: memo.title, uri: memoUri(memo.id) }
      : proposal
        ? {
            kind: 'proposal',
            id: proposal.id,
            label: proposal.title,
            uri: proposalUri(liveProject(projects, proposal.projectId) ?? proposal.projectId, proposal.id),
          }
        : null

  const refs = normalizeAssistantRefs(input.refs).slice(0, ASSISTANT_CONTEXT_REF_LIMIT)
  const projectId =
    viewProjectId ??
    task?.projectId ??
    (memo?.taskId ? tasks.find((item) => item.id === memo.taskId && !item.deletedAt)?.projectId : null) ??
    proposal?.projectId ??
    null

  return {
    at: now.toISOString(),
    today,
    locale: input.lang,
    view: { kind: input.view.kind, id: input.view.id ?? null },
    projectId: project ? project.id : projectId,
    selection,
    refs,
    permissions: {
      canWrite: input.permissions?.canWrite ?? true,
      canDelegate: input.permissions?.canDelegate ?? false,
    },
  }
}

const ASSISTANT_REF_KINDS: readonly AssistantRefKind[] = ['task', 'proposal', 'memo', 'project']

function normalizeAssistantRef(raw: unknown): AssistantRef | null {
  const source = record(raw)
  if (!source) return null
  const kind = ASSISTANT_REF_KINDS.find((value) => value === source.kind)
  const id = typeof source.id === 'string' ? source.id.trim() : ''
  if (!kind || !id) return null
  const label = typeof source.label === 'string' && source.label.trim() ? source.label.trim().slice(0, 200) : undefined
  const uri = typeof source.uri === 'string' && source.uri.trim() ? source.uri.trim().slice(0, 500) : undefined
  return { kind, id, ...(label ? { label } : {}), ...(uri ? { uri } : {}) }
}

function normalizeAssistantRefs(raw: unknown): AssistantRef[] {
  if (!Array.isArray(raw)) return []
  const out: AssistantRef[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const ref = normalizeAssistantRef(item)
    if (!ref) continue
    const key = `${ref.kind}:${ref.id}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(ref)
  }
  return out
}

/** Tolerant parser for a context coming over the tiny API. */
export function parseAssistantContext(raw: unknown): AssistantContext {
  const source = record(raw) ?? {}
  const viewSource = record(source.view) ?? {}
  const permissions = record(source.permissions) ?? {}
  const now = new Date()
  const at =
    typeof source.at === 'string' && !Number.isNaN(Date.parse(source.at))
      ? source.at
      : now.toISOString()
  const today = typeof source.today === 'string' && isDayKeyValue(source.today) ? source.today : localDayKey(now)
  const selection = normalizeAssistantRef(source.selection)
  const refs = normalizeAssistantRefs(source.refs).slice(0, ASSISTANT_CONTEXT_REF_LIMIT)
  return {
    at,
    today,
    locale: source.locale === 'zh' ? 'zh' : 'en',
    view: {
      kind: text(viewSource.kind) || 'today',
      id: typeof viewSource.id === 'string' ? viewSource.id : null,
    },
    projectId: typeof source.projectId === 'string' && source.projectId ? source.projectId : null,
    selection,
    refs,
    permissions: {
      canWrite: permissions.canWrite !== false,
      canDelegate: permissions.canDelegate === true,
    },
  }
}

/* ── Assistant actions ───────────────────────────────────────────────────── */

export interface CreateTaskAction {
  kind: 'create_task'
  title: string
  notes: string
  projectId: string | null
  when: Task['when']
  deadline: string | null
  priority: Priority
  tagIds: string[]
}

export interface UpdateTaskAction {
  kind: 'update_task'
  id: string
  patch: Partial<
    Pick<Task, 'title' | 'notes' | 'when' | 'deadline' | 'priority' | 'stage' | 'projectId'>
  >
}

export interface CompleteTaskAction {
  kind: 'complete_task'
  id: string
  completed: boolean
}

export interface CreateMemoAction {
  kind: 'create_memo'
  taskId: string
  title: string
  body: string
}

export interface OpenUriAction {
  kind: 'open_uri'
  uri: string
}

export type AssistantAction =
  | CreateTaskAction
  | UpdateTaskAction
  | CompleteTaskAction
  | CreateMemoAction
  | OpenUriAction

export type AssistantActionResult =
  | { kind: 'create_task'; ok: true; taskId: string; uri: string }
  | { kind: 'update_task'; ok: true; taskId: string; uri: string }
  | { kind: 'complete_task'; ok: true; taskId: string; uri: string }
  | { kind: 'create_memo'; ok: true; memoId: string; uri: string }
  | { kind: 'open_uri'; ok: true; uri: string }

export interface AssistantUndoEntry {
  kind: 'task' | 'memo'
  id: string
  before: Task | Memo | null
}

export interface AssistantAnswer {
  reply: string
  actions: AssistantAction[]
  needsConfirm: boolean
  rejected: string[]
}

export const ASSISTANT_HISTORY_LIMIT = 6

export interface AssistantHistoryTurn {
  role: 'user' | 'assistant'
  text: string
}

export type AssistantStreamEvent =
  | { requestId: string; kind: 'delta'; text: string }
  | { requestId: string; kind: 'status'; status: string }
  | {
      requestId: string
      kind: 'tool'
      tool: { name: string; status: 'start' | 'end' | 'error'; detail?: string }
    }

/** Keep the recent conversation bounded and drop malformed entries. */
export function normalizeAssistantHistory(raw: unknown): AssistantHistoryTurn[] {
  if (!Array.isArray(raw)) return []
  const out: AssistantHistoryTurn[] = []
  for (const item of raw) {
    const source = record(item)
    if (!source) continue
    const role = source.role === 'assistant' ? 'assistant' : source.role === 'user' ? 'user' : null
    const text = clip(typeof source.text === 'string' ? source.text.trim() : '', 2000)
    if (!role || !text) continue
    out.push({ role, text })
  }
  return out.slice(-ASSISTANT_HISTORY_LIMIT)
}

export function appendAssistantHistory(
  history: readonly AssistantHistoryTurn[],
  user: string,
  assistant: string,
): AssistantHistoryTurn[] {
  const next = normalizeAssistantHistory(history)
  const userText = clip(user.trim(), 1000)
  const assistantText = clip(assistant.trim(), 2000)
  if (userText) next.push({ role: 'user', text: userText })
  if (assistantText) next.push({ role: 'assistant', text: assistantText })
  return next.slice(-ASSISTANT_HISTORY_LIMIT)
}

/**
 * Text shown while a reply is streaming: once the model starts an action
 * fence, hide the machine block from the visible answer.
 */
export function visibleAssistantReply(raw: string): string {
  const text = String(raw ?? '')
  const markers = ['```assistant-actions', '```actions']
  let cut = text.length
  for (const marker of markers) {
    const index = text.indexOf(marker)
    if (index >= 0 && index < cut) cut = index
  }
  return text.slice(0, cut).trimEnd()
}

export type AssistantValidation =
  | { ok: true; action: AssistantAction }
  | { ok: false; reason: string }

export interface AssistantLibraryView {
  tasks: readonly Task[]
  projects: readonly Project[]
  tags: readonly Tag[]
  memos: readonly Memo[]
  proposals: readonly Proposal[]
}

function resolveWhenValue(value: unknown, today: string): Task['when'] | undefined {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') return undefined
  const raw = value.trim().toLowerCase()
  if (!raw) return null
  if (raw === 'someday') return 'someday'
  if (raw === 'today') return today
  if (raw === 'tomorrow') return addDaysToKey(today, 1)
  return isDayKeyValue(raw) ? raw : undefined
}

function resolveDeadlineValue(value: unknown, today: string): string | null | undefined {
  if (value === null || value === undefined || value === '') return null
  const when = resolveWhenValue(value, today)
  if (when === undefined) return undefined
  return when === 'someday' ? null : when
}

function resolvePriorityValue(value: unknown): Priority | null {
  if (value === null || value === undefined || value === '') return 0
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return n === 0 || n === 1 || n === 2 || n === 3 ? (n as Priority) : null
}

function resolveStageValue(value: unknown): KanbanStage | null {
  return value === 'inbox' || value === 'todo' || value === 'doing' || value === 'done'
    ? value
    : null
}

function cleanTagIds(value: unknown, tags: readonly Tag[]): string[] | string {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) return 'tagIds must be an array'
  const ids: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim()) return 'tagIds must contain strings'
    const tag = tags.find((entry) => entry.id === item && !entry.deletedAt)
    if (!tag) return `unknown tag ${item}`
    if (!ids.includes(tag.id)) ids.push(tag.id)
  }
  return ids
}

/**
 * Validate and normalize one model-proposed action.
 *
 * Unknown kinds, missing/deleted targets and out-of-range fields are rejected
 * (rather than thrown) so one bad proposal never breaks the whole answer.
 */
export function validateAssistantAction(
  raw: unknown,
  library: AssistantLibraryView,
  options: { today?: string } = {},
): AssistantValidation {
  const source = record(raw)
  if (!source) return { ok: false, reason: 'action must be an object' }
  const today = options.today && isDayKeyValue(options.today) ? options.today : localDayKey()
  const kind = text(source.kind)

  if (kind === 'create_task') {
    const title = clip(text(source.title), 200)
    if (!title) return { ok: false, reason: 'task title is required' }
    const projectIdRaw = source.projectId
    let projectId: string | null = null
    if (typeof projectIdRaw === 'string' && projectIdRaw.trim()) {
      const project = liveProject(library.projects, projectIdRaw.trim())
      if (!project) return { ok: false, reason: `unknown project ${projectIdRaw}` }
      projectId = project.id
    } else if (projectIdRaw !== null && projectIdRaw !== undefined && projectIdRaw !== '') {
      return { ok: false, reason: 'projectId must be a string or null' }
    }
    const when = resolveWhenValue(source.when, today)
    if (when === undefined) return { ok: false, reason: 'invalid task when value' }
    const deadline = resolveDeadlineValue(source.deadline, today)
    if (deadline === undefined) return { ok: false, reason: 'invalid task deadline value' }
    const priority = resolvePriorityValue(source.priority)
    if (priority === null) return { ok: false, reason: 'priority must be 0–3' }
    const tagIds = cleanTagIds(source.tagIds, library.tags)
    if (typeof tagIds === 'string') return { ok: false, reason: tagIds }
    return {
      ok: true,
      action: {
        kind: 'create_task',
        title,
        notes: clip(typeof source.notes === 'string' ? source.notes : '', ASSISTANT_NOTES_LIMIT),
        projectId,
        when,
        deadline,
        priority,
        tagIds,
      },
    }
  }

  if (kind === 'update_task') {
    const id = text(source.id)
    const task = liveTask(library.tasks, id)
    if (!task) return { ok: false, reason: `unknown task ${id || '(missing)'}` }
    const rawPatch = record(source.patch)
    if (!rawPatch) return { ok: false, reason: 'update_task needs a patch object' }
    const patch: UpdateTaskAction['patch'] = {}
    if (typeof rawPatch.title === 'string') {
      const title = clip(rawPatch.title.trim(), 200)
      if (!title) return { ok: false, reason: 'task title cannot be empty' }
      patch.title = title
    }
    if (typeof rawPatch.notes === 'string') patch.notes = clip(rawPatch.notes, ASSISTANT_NOTES_LIMIT)
    if ('when' in rawPatch) {
      const when = resolveWhenValue(rawPatch.when, today)
      if (when === undefined) return { ok: false, reason: 'invalid task when value' }
      patch.when = when
    }
    if ('deadline' in rawPatch) {
      const deadline = resolveDeadlineValue(rawPatch.deadline, today)
      if (deadline === undefined) return { ok: false, reason: 'invalid task deadline value' }
      patch.deadline = deadline
    }
    if ('priority' in rawPatch) {
      const priority = resolvePriorityValue(rawPatch.priority)
      if (priority === null) return { ok: false, reason: 'priority must be 0–3' }
      patch.priority = priority
    }
    if ('stage' in rawPatch) {
      const stage = resolveStageValue(rawPatch.stage)
      if (!stage) return { ok: false, reason: 'stage must be inbox, todo, doing or done' }
      patch.stage = stage
    }
    if ('projectId' in rawPatch) {
      if (rawPatch.projectId === null || rawPatch.projectId === '') patch.projectId = null
      else if (typeof rawPatch.projectId === 'string') {
        const project = liveProject(library.projects, rawPatch.projectId)
        if (!project) return { ok: false, reason: `unknown project ${rawPatch.projectId}` }
        patch.projectId = project.id
      } else return { ok: false, reason: 'projectId must be a string or null' }
    }
    if (Object.keys(patch).length === 0) return { ok: false, reason: 'update_task patch is empty' }
    return { ok: true, action: { kind: 'update_task', id: task.id, patch } }
  }

  if (kind === 'complete_task') {
    const task = liveTask(library.tasks, text(source.id))
    if (!task) return { ok: false, reason: `unknown task ${text(source.id) || '(missing)'}` }
    return {
      ok: true,
      action: { kind: 'complete_task', id: task.id, completed: source.completed !== false },
    }
  }

  if (kind === 'create_memo') {
    const task = liveTask(library.tasks, text(source.taskId))
    if (!task) return { ok: false, reason: `unknown task ${text(source.taskId) || '(missing)'}` }
    const body = clip(typeof source.body === 'string' ? source.body : '', ASSISTANT_MEMO_BODY_LIMIT)
    if (!body.trim()) return { ok: false, reason: 'memo body is required' }
    const title = clip(text(source.title) || 'Assistant note', 200)
    return { ok: true, action: { kind: 'create_memo', taskId: task.id, title, body } }
  }

  if (kind === 'open_uri') {
    const uri = text(source.uri)
    if (!uri || uri.length > 500) return { ok: false, reason: 'open_uri needs a short URI' }
    const route = parseTodoRoute(uri)
    if (!route || route.kind === 'unknown') return { ok: false, reason: `unknown URI ${uri}` }
    return { ok: true, action: { kind: 'open_uri', uri } }
  }

  return { ok: false, reason: `unknown action kind ${kind || '(missing)'}` }
}

export function isWriteAssistantAction(action: AssistantAction): boolean {
  return action.kind !== 'open_uri'
}

/** Parse a model reply: JSON `{reply, actions, needsConfirm}` with graceful text fallback. */
export function parseAssistantAnswer(
  rawText: string,
  library: AssistantLibraryView,
  options: { today?: string } = {},
): AssistantAnswer {
  const trimmed = String(rawText ?? '').trim()
  const fallbackReply = clip(trimmed, ASSISTANT_REPLY_LIMIT)
  if (!trimmed) return { reply: '', actions: [], needsConfirm: false, rejected: [] }

  const validateActions = (list: unknown[]): { actions: AssistantAction[]; rejected: string[] } => {
    const actions: AssistantAction[] = []
    const rejected: string[] = []
    for (const raw of list.slice(0, ASSISTANT_ACTION_LIMIT)) {
      const result = validateAssistantAction(raw, library, options)
      if (result.ok) actions.push(result.action)
      else rejected.push(result.reason)
    }
    return { actions, rejected }
  }

  // P1 streaming format: natural reply + fenced assistant-actions array.
  const actionBlock = /```(?:assistant-actions|actions)\s*([\s\S]*?)```/i.exec(trimmed)
  if (actionBlock) {
    let list: unknown[] = []
    try {
      const parsed = JSON.parse(actionBlock[1].trim())
      const maybe = record(parsed)
      list = Array.isArray(parsed) ? parsed : Array.isArray(maybe?.actions) ? (maybe!.actions as unknown[]) : []
    } catch {
      list = []
    }
    const { actions, rejected } = validateActions(list)
    const reply = clip(
      trimmed.replace(actionBlock[0], '').trim() || fallbackReply,
      ASSISTANT_REPLY_LIMIT,
    )
    return {
      reply,
      actions,
      needsConfirm: actions.some(isWriteAssistantAction),
      rejected: rejected.length > 0 ? rejected : actionBlock ? [] : ['INVALID_ACTIONS_JSON'],
    }
  }

  // P0 structured JSON format: {"reply": "...", "actions": [...], "needsConfirm": true}
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
  const start = unfenced.indexOf('{')
  const end = unfenced.lastIndexOf('}')
  const jsonText = start >= 0 && end > start ? unfenced.slice(start, end + 1) : unfenced
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    return { reply: fallbackReply, actions: [], needsConfirm: false, rejected: [] }
  }
  const source = record(parsed)
  if (!source) return { reply: fallbackReply, actions: [], needsConfirm: false, rejected: [] }

  const reply = clip(
    typeof source.reply === 'string' && source.reply.trim() ? source.reply.trim() : fallbackReply,
    ASSISTANT_REPLY_LIMIT,
  )
  const rawActions = Array.isArray(source.actions) ? source.actions.slice(0, ASSISTANT_ACTION_LIMIT) : []
  const { actions, rejected } = validateActions(rawActions)
  const needsConfirm =
    actions.some(isWriteAssistantAction) || (source.needsConfirm === true && actions.length > 0)
  return { reply, actions, needsConfirm, rejected }
}

/* ── Assistant prompt (bounded) ──────────────────────────────────────────── */

function taskLine(task: Task, projects: readonly Project[]): string {
  const project = task.projectId ? projects.find((item) => item.id === task.projectId)?.title : null
  const parts = [`- [${task.id}] ${clip(task.title.replace(/\s+/g, ' '), 120)}`]
  if (project) parts.push(`project=${project}`)
  parts.push(`stage=${task.stage}`)
  if (task.when) parts.push(`when=${task.when}`)
  if (task.deadline) parts.push(`deadline=${task.deadline}`)
  if (task.priority) parts.push(`priority=${task.priority}`)
  return parts.join(' | ')
}

function scopedTasks(library: AssistantLibraryView, context: AssistantContext): Task[] {
  const active = library.tasks.filter((task) => !task.deletedAt)
  const projectId = context.projectId
  const tagId = context.view.kind === 'tag' ? context.view.id ?? null : null
  let list: Task[]
  switch (context.view.kind) {
    case 'project':
      list = projectId ? active.filter((task) => task.projectId === projectId) : active
      break
    case 'tag':
      list = tagId ? active.filter((task) => task.tagIds.includes(tagId)) : active
      break
    case 'today':
      list = active.filter((task) => {
        if (task.status !== 'open') return false
        const whenDay = task.when && isDayKeyValue(task.when) ? task.when : null
        return (
          whenDay !== null && whenDay <= context.today
            ? true
            : task.when === context.today || (task.deadline !== null && task.deadline <= context.today)
        )
      })
      break
    case 'inbox':
      list = active.filter((task) => task.status === 'open' && !task.projectId && !task.when)
      break
    case 'upcoming':
      list = active.filter(
        (task) =>
          task.status === 'open' &&
          ((task.when && isDayKeyValue(task.when) && task.when > context.today) ||
            Boolean(task.deadline && task.deadline > context.today)),
      )
      break
    case 'someday':
      list = active.filter((task) => task.status === 'open' && task.when === 'someday')
      break
    case 'logbook':
      list = active
        .filter((task) => task.status === 'completed')
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      break
    case 'area': {
      const projectIds = new Set(
        library.projects
          .filter((project) => project.areaId === context.view.id)
          .map((project) => project.id),
      )
      list = active.filter((task) => task.projectId !== null && projectIds.has(task.projectId))
      break
    }
    default:
      list = active.filter((task) => task.status === 'open')
  }
  return projectId && context.view.kind !== 'project' && context.view.kind !== 'tag'
    ? list.filter((task) => task.projectId === projectId)
    : list
}

/** Render the bounded context + instructions sent as the assistant system prompt. */
export function buildAssistantPrompt(input: {
  context: AssistantContext
  library: AssistantLibraryView
  history?: readonly AssistantHistoryTurn[]
  /** optional user request, kept here when tests/debug want a single string */
  text?: string
}): string {
  const { context, library } = input
  const lines: string[] = [
    "You are Tiny-Todo's global assistant. You help with the app's tasks, projects, memos, proposals, views and navigation.",
    'You do NOT edit repository files or run shell commands; coding work is delegated to project agents.',
    'Use only the IDs and facts present in the context or task summary below. Never invent task/project/tag IDs.',
    'For mutations return whitelisted actions; write actions need user confirmation. Prefer proposing a small number of precise actions.',
    'Answer in the same language as the user as natural, concise text (it may be streamed to the user).',
    'If you need the app to change something, append at the very end ONE fenced block:',
    '```assistant-actions',
    '[{"kind":"create_task","title":"..."}]',
    '```',
    'Do not wrap the whole reply in JSON unless you have no actions and prefer it; write normal prose.',
    'Allowed actions:',
    '- {"kind":"create_task","title":"...","notes":"","projectId":"proj_…"|null,"when":"YYYY-MM-DD"|"someday"|null,"deadline":"YYYY-MM-DD"|null,"priority":0-3,"tagIds":["tag_…"]}',
    '- {"kind":"update_task","id":"task_…","patch":{"title":"...","notes":"...","when":"YYYY-MM-DD"|null,"deadline":"YYYY-MM-DD"|null,"priority":0-3,"stage":"inbox|todo|doing|done","projectId":"proj_…"|null}}',
    '- {"kind":"complete_task","id":"task_…","completed":true|false}',
    '- {"kind":"create_memo","taskId":"task_…","title":"...","body":"..."}',
    '- {"kind":"open_uri","uri":"tiny-todo://..."}',
    '',
    `Local date: ${context.today} (${context.at}) · locale: ${context.locale}`,
    `Current view: ${context.view.kind}${context.view.id ? ` (${context.view.id})` : ''}`,
  ]

  const project = liveProject(library.projects, context.projectId)
  if (project) {
    lines.push(`Current project: ${project.title} [${project.id}] key=${project.key}`)
    if (project.notes.trim()) lines.push(`Project notes: ${clip(project.notes.trim(), 400)}`)
  }
  if (context.permissions.canWrite === false) {
    lines.push('Permissions: read-only (do not return write actions).')
  }

  if (input.history && input.history.length > 0) {
    lines.push('')
    lines.push('Recent conversation (oldest first):')
    for (const turn of normalizeAssistantHistory(input.history)) {
      lines.push(`- ${turn.role}: ${clip(turn.text, 500)}`)
    }
  }

  if (context.selection) {
    const ref = context.selection
    lines.push(`Selected ${ref.kind}: ${ref.label ?? ref.id}${ref.uri ? ` (${ref.uri})` : ''}`)
    if (ref.kind === 'task') {
      const task = liveTask(library.tasks, ref.id)
      if (task) {
        lines.push(
          `Selected task details: id=${task.id}; title=${task.title}; status=${task.status}; stage=${task.stage}; ` +
            `when=${task.when ?? 'null'}; deadline=${task.deadline ?? 'null'}; priority=${task.priority}`,
        )
        if (task.notes.trim()) lines.push(`Selected task notes: ${clip(task.notes.trim(), 1000)}`)
        if (task.checklist.length) {
          lines.push(
            `Selected task checklist: ${task.checklist
              .slice(0, 12)
              .map((item) => `${item.done ? '[x]' : '[ ]'} ${clip(item.title, 80)}`)
              .join('; ')}`,
          )
        }
      }
    } else if (ref.kind === 'proposal') {
      const proposal = library.proposals.find((item) => item.id === ref.id && !item.deletedAt)
      if (proposal) {
        lines.push(`Selected proposal: ${proposal.title} — ${clip(proposal.goal, 500)}`)
      }
    } else if (ref.kind === 'memo') {
      const memo = library.memos.find((item) => item.id === ref.id && !item.deletedAt)
      if (memo) lines.push(`Selected memo: ${memo.title} — ${clip(memo.excerpt, 300)}`)
    } else if (ref.kind === 'project') {
      const selectedProject = liveProject(library.projects, ref.id)
      if (selectedProject) lines.push(`Selected project: ${selectedProject.title} [${selectedProject.id}]`)
    }
  }

  if (context.refs.length > 0) {
    lines.push('Referenced items:')
    for (const ref of context.refs) {
      lines.push(`- ${ref.kind}: ${clip(ref.label ?? ref.id, 120)}${ref.uri ? ` (${ref.uri})` : ''}`)
    }
  }

  const activeTasks = library.tasks.filter((task) => !task.deletedAt)
  const openTasks = activeTasks.filter((task) => task.status === 'open')
  const overdue = openTasks.filter((task) => {
    const whenDay = task.when && isDayKeyValue(task.when) ? task.when : null
    return (
      (task.deadline !== null && task.deadline < context.today) ||
      (whenDay !== null && whenDay < context.today)
    )
  }).length
  const dueToday = openTasks.filter(
    (task) =>
      task.when === context.today ||
      task.deadline === context.today ||
      (task.deadline !== null && task.deadline < context.today),
  ).length
  lines.push('')
  lines.push(`Open tasks: ${openTasks.length} · overdue: ${overdue} · due today: ${dueToday}`)

  const visible = scopedTasks(library, context)
  const open = visible.filter((task) => task.status === 'open')
  const completed = context.view.kind === 'logbook' ? visible : []
  const listed = (completed.length > 0 ? completed : open).slice(0, ASSISTANT_VISIBLE_TASK_LIMIT)
  lines.push(`Tasks in current view (showing ${listed.length} of ${visible.length}, max ${ASSISTANT_VISIBLE_TASK_LIMIT}):`)
  if (listed.length === 0) lines.push('- (none)')
  else for (const task of listed) lines.push(taskLine(task, library.projects))

  return lines.join('\n')
}

/* ── Local deterministic commands ────────────────────────────────────────── */

export type AssistantLocalCommand =
  | { kind: 'navigate'; uri: string; label: string }
  | { kind: 'quick_prompt'; id: 'overdue' | 'tomorrow' }
  | { kind: 'capture'; text: string }

const VIEW_ALIASES: Record<string, string> = {
  inbox: 'inbox',
  '收件箱': 'inbox',
  today: 'today',
  '今天': 'today',
  '今日': 'today',
  upcoming: 'upcoming',
  '计划': 'upcoming',
  '即将': 'upcoming',
  anytime: 'anytime',
  '随时': 'anytime',
  '任意时间': 'anytime',
  someday: 'someday',
  '某天': 'someday',
  logbook: 'logbook',
  '已完成': 'logbook',
  '日志': 'logbook',
  kanban: 'kanban',
  '看板': 'kanban',
  skills: 'skills',
  '技能': 'skills',
  links: 'links',
  '链接': 'links',
  agents: 'agents',
  '智能体': 'agents',
}

/** Strip capture trigger words and collapse spaces, but keep line breaks. */
function cleanCaptureText(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/提醒我/g, ' ')
    .replace(/remind me(?: to)?/gi, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .trim()
}

/**
 * Recognize the high-frequency commands that should never spend a model call.
 * Anything not matched here falls through to `assistant:ask`.
 */
export function parseAssistantLocalCommand(
  input: string,
  projects: readonly Pick<Project, 'id' | 'key' | 'title'>[],
): AssistantLocalCommand | null {
  const raw = String(input ?? '').trim()
  if (!raw) return null
  const lower = raw.toLowerCase()
  const compact = lower.replace(/[?？!！。.]+$/g, '').trim()

  if (
    compact === 'overdue' ||
    compact === 'what is overdue' ||
    compact === 'summarize overdue' ||
    compact === 'summary overdue' ||
    compact === 'summarise what is overdue' ||
    compact === 'summarize what is overdue' ||
    compact === '总结过期任务' ||
    compact === '查看过期任务' ||
    compact === '看看过期任务' ||
    compact === '过期任务' ||
    compact === '总结过期' ||
    compact === '总结逾期任务'
  ) {
    return { kind: 'quick_prompt', id: 'overdue' }
  }
  if (
    compact === 'plan tomorrow' ||
    compact === 'plan for tomorrow' ||
    compact === 'tomorrow plan' ||
    compact === '规划明天' ||
    compact === '计划明天' ||
    compact === '安排明天' ||
    compact === '明天怎么安排'
  ) {
    return { kind: 'quick_prompt', id: 'tomorrow' }
  }

  const nav = /^(?:打开|去|跳到|go to|open|show)\s*(.+)$/i.exec(raw)
  if (nav) {
    const target = nav[1].trim().replace(/[?？!！。.]+$/g, '').trim()
    const view = VIEW_ALIASES[target.toLowerCase()] ?? VIEW_ALIASES[target]
    if (view) {
      return {
        kind: 'navigate',
        uri: viewUri(view as Parameters<typeof viewUri>[0]),
        label: target,
      }
    }
    const needle = target.toLowerCase()
    const project = projects.find(
      (item) =>
        item.title.toLowerCase() === needle ||
        item.key.toLowerCase() === needle ||
        item.key.toLowerCase().startsWith(needle) ||
        item.title.toLowerCase().startsWith(needle),
    )
    if (project) {
      return {
        kind: 'navigate',
        uri: buildTodoRouteUri({ kind: 'project', project: projectRef(project) }),
        label: project.title,
      }
    }
  }

  const capturePrefix =
    /^(?:\/add|add task|add|todo|capture)(?:[ \t]+|\n[ \t]*)([\s\S]+)$/i.exec(raw) ??
    /^(?:记一下|记下|新建任务|添加任务|添加|提醒我)[ \t]*(?:\n[ \t]*)?([\s\S]+)$/.exec(raw)
  if (capturePrefix) {
    const cleaned = cleanCaptureText(capturePrefix[1])
    if (cleaned) return { kind: 'capture', text: cleaned }
  }

  if (/提醒我/.test(raw) && !/[?？]$/.test(raw)) {
    const cleaned = cleanCaptureText(raw)
    if (cleaned) return { kind: 'capture', text: cleaned }
  }

  const isQuestion = /[?？]$/.test(raw) || /^(what|which|who|when|where|why|how|今天有什么|哪些|什么|多少)/i.test(raw)
  if (!isQuestion) {
    const hasQuickToken =
      /(^|\s)[#@]\S/.test(raw) || /(^|\s)(?:!|!1|!2|!3|!!|!!!)(\s|$)/.test(raw)
    if (hasQuickToken) return { kind: 'capture', text: raw }
  }

  return null
}

/* ── Applying actions & undo ─────────────────────────────────────────────── */

export interface AssistantApplyOutcome {
  library: Library
  results: AssistantActionResult[]
  undo: AssistantUndoEntry[]
}

function taskUriFor(
  task: Task,
  projects: readonly Project[],
): string {
  const project = task.projectId
    ? projects.find((item) => item.id === task.projectId && !item.deletedAt) ?? null
    : null
  return taskUri(project, task.id)
}

/** Apply already-validated actions to a library copy; returns results and undo entries. */
export function applyAssistantActions(
  library: Library,
  actions: readonly AssistantAction[],
  options: { now?: string; idFor?: (prefix: string) => string } = {},
): AssistantApplyOutcome {
  const now = options.now ?? new Date().toISOString()
  const idFor = options.idFor ?? ((prefix: string) => createId(prefix))
  const tasks = library.tasks.map((item) => ({ ...item }))
  const memos = library.memos.map((item) => ({ ...item }))
  const results: AssistantActionResult[] = []
  const undo: AssistantUndoEntry[] = []
  const projects = library.projects

  for (const action of actions) {
    if (action.kind === 'create_task') {
      const id = idFor('task')
      const task: Task = {
        id,
        title: action.title,
        notes: action.notes,
        status: 'open',
        stage: action.projectId || action.when ? 'todo' : 'inbox',
        projectId: action.projectId,
        tagIds: [...action.tagIds],
        when: action.when,
        deadline: action.deadline,
        priority: action.priority,
        checklist: [],
        repeat: null,
        pinned: false,
        reviewAt: null,
        reviewNote: '',
        sourceTaskId: null,
        sourceMemoId: null,
        proposalId: null,
        order: Date.parse(now) + tasks.length,
        commit: '',
        branch: '',
        worktree: '',
        stageUri: '',
        machine: '',
        model: '',
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        deletedAt: null,
      }
      tasks.unshift(task)
      undo.push({ kind: 'task', id, before: null })
      results.push({
        kind: 'create_task',
        ok: true,
        taskId: id,
        uri: taskUriFor(task, projects),
      })
      continue
    }

    if (action.kind === 'update_task') {
      const index = tasks.findIndex((item) => item.id === action.id && !item.deletedAt)
      if (index < 0) continue
      const before = { ...tasks[index] }
      const next: Task = { ...tasks[index], ...action.patch, updatedAt: now }
      if (action.patch.stage) {
        if (action.patch.stage === 'done') {
          next.status = 'completed'
          next.stage = 'done'
          next.completedAt = next.completedAt ?? now
          next.reviewAt = null
          next.reviewNote = ''
        } else {
          next.status = 'open'
          next.stage = action.patch.stage
          next.completedAt = null
          if (action.patch.stage === 'inbox') {
            next.projectId = null
            next.when = null
          }
        }
      }
      if (next.stage === 'inbox' && (next.projectId || next.when)) next.stage = 'todo'
      tasks[index] = next
      undo.push({ kind: 'task', id: next.id, before })
      results.push({ kind: 'update_task', ok: true, taskId: next.id, uri: taskUriFor(next, projects) })
      continue
    }

    if (action.kind === 'complete_task') {
      const index = tasks.findIndex((item) => item.id === action.id && !item.deletedAt)
      if (index < 0) continue
      const before = { ...tasks[index] }
      const next: Task = { ...tasks[index], updatedAt: now }
      if (action.completed) {
        next.status = 'completed'
        next.stage = 'done'
        next.completedAt = next.completedAt ?? now
        next.reviewAt = null
        next.reviewNote = ''
      } else {
        next.status = 'open'
        next.stage = 'todo'
        next.completedAt = null
      }
      tasks[index] = next
      undo.push({ kind: 'task', id: next.id, before })
      results.push({ kind: 'complete_task', ok: true, taskId: next.id, uri: taskUriFor(next, projects) })
      continue
    }

    if (action.kind === 'create_memo') {
      const id = idFor('memo')
      const memo: Memo = {
        id,
        taskId: action.taskId,
        title: action.title,
        body: action.body,
        bodyLoaded: true,
        excerpt: memoExcerpt(action.body),
        pinned: false,
        order: Date.parse(now) + memos.length,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      }
      memos.unshift(memo)
      undo.push({ kind: 'memo', id, before: null })
      results.push({ kind: 'create_memo', ok: true, memoId: id, uri: memoUri(id) })
      continue
    }

    if (action.kind === 'open_uri') {
      results.push({ kind: 'open_uri', ok: true, uri: action.uri })
    }
  }

  return {
    library: { ...library, tasks, memos, updatedAt: now },
    results,
    undo,
  }
}

/** Restore the entities captured by the last `applyAssistantActions`. */
export function applyAssistantUndo(
  library: Library,
  undo: readonly AssistantUndoEntry[],
  options: { now?: string } = {},
): Library {
  const now = options.now ?? new Date().toISOString()
  let tasks = library.tasks.map((item) => ({ ...item }))
  let memos = library.memos.map((item) => ({ ...item }))
  for (const entry of [...undo].reverse()) {
    if (entry.kind === 'task') {
      const index = tasks.findIndex((item) => item.id === entry.id)
      const before = entry.before as Task | null
      if (!before) {
        if (index >= 0) tasks = tasks.filter((item) => item.id !== entry.id)
      } else if (index >= 0) {
        tasks[index] = { ...before }
      } else {
        tasks.push({ ...before })
      }
    } else {
      const index = memos.findIndex((item) => item.id === entry.id)
      const before = entry.before as Memo | null
      if (!before) {
        if (index >= 0) memos = memos.filter((item) => item.id !== entry.id)
      } else if (index >= 0) {
        memos[index] = { ...before }
      } else {
        memos.push({ ...before })
      }
    }
  }
  return { ...library, tasks, memos, updatedAt: now }
}

/** Context bar helpers shared by the panel and tests. */
export function assistantContextSummary(
  context: AssistantContext,
  projects: readonly Project[],
): { view: string; project: string | null; selection: string | null } {
  const project = liveProject(projects, context.projectId)
  return {
    view: context.view.kind,
    project: project?.title ?? null,
    selection: context.selection?.label ?? null,
  }
}
