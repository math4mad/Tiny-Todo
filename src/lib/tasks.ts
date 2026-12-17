import {
  createId,
  type AgentRun,
  type Area,
  type ChatMessage,
  type Memo,
  type Priority,
  type Project,
  type Tag,
  type Task,
  type When,
} from '@/shared/types'
import { dayKey } from '@/shared/dates'
import { memoExcerpt } from '@/shared/library'
import { slugify } from '@/shared/uri'
import { nowIso } from './utils'

export function makeTask(
  fields: Partial<Task> & Pick<Task, 'title'>,
): Task {
  const stamp = nowIso()
  const status = fields.status ?? 'open'
  const projectId = fields.projectId ?? null
  const when = fields.when ?? null
  return {
    id: createId('task'),
    notes: '',
    status,
    stage:
      fields.stage ??
      (status !== 'open' ? 'done' : !projectId && !when ? 'inbox' : 'todo'),
    projectId,
    tagIds: [],
    when,
    deadline: null,
    priority: 0,
    checklist: [],
    repeat: null,
    pinned: false,
    reviewAt: null,
    reviewNote: '',
    sourceTaskId: null,
    sourceMemoId: null,
    order: Date.now(),
    commit: '',
    machine: '',
    model: '',
    createdAt: stamp,
    updatedAt: stamp,
    completedAt: null,
    deletedAt: null,
    ...fields,
    proposalId: fields.proposalId ?? null,
    title: fields.title.trim() || 'New to-do',
  }
}

export function makeMemo(fields: Partial<Memo> & { taskId: Memo['taskId'] }): Memo {
  const stamp = nowIso()
  const memo: Memo = {
    id: createId('memo'),
    title: '',
    body: '',
    bodyLoaded: true,
    excerpt: '',
    pinned: false,
    order: Date.now(),
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...fields,
  }
  // Stage 50 — the preview the list shows while the body lives in SQLite.
  return { ...memo, excerpt: memo.excerpt || memoExcerpt(memo.body) }
}

export function makeChatMessage(
  fields: Partial<ChatMessage> & Pick<ChatMessage, 'content'>,
): ChatMessage {
  const stamp = nowIso()
  return {
    id: createId('chat'),
    taskId: null,
    projectId: null,
    sender: 'user',
    agentId: null,
    agentName: '',
    action: null,
    meta: null,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...fields,
  }
}

export function makeProject(fields: Partial<Project> & Pick<Project, 'title'>): Project {
  const stamp = nowIso()
  const id = fields.id ?? createId('proj')
  return {
    notes: '',
    areaId: null,
    color: '#6d5efc',
    icon: 'list',
    repo: null,
    suspendAfterDays: null,
    suspendedAt: null,
    suspendedBy: null,
    order: Date.now(),
    createdAt: stamp,
    updatedAt: stamp,
    completedAt: null,
    deletedAt: null,
    ...fields,
    id,
    key: fields.key?.trim() || slugify(fields.title, slugify(id, 'project')),
    title: fields.title.trim() || 'New project',
  }
}

export function makeArea(fields: Partial<Area> & Pick<Area, 'title'>): Area {
  const stamp = nowIso()
  return {
    id: createId('area'),
    color: '#8e8e93',
    order: Date.now(),
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...fields,
    title: fields.title.trim() || 'New area',
  }
}

export function makeTag(fields: Partial<Tag> & Pick<Tag, 'title'>): Tag {
  const stamp = nowIso()
  return {
    id: createId('tag'),
    color: '#30b0c7',
    preset: null,
    order: Date.now(),
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...fields,
    title: fields.title.trim().replace(/^#/, '') || 'tag',
  }
}

export interface QuickAddResult {
  title: string
  projectId: string | null
  tagIds: string[]
  newTags: string[]
  when: When
  priority: Priority
}

const PRIORITY: Record<string, Priority> = { '!': 1, '!!': 2, '!!!': 3, '!1': 1, '!2': 2, '!3': 3 }

/**
 * Tiny natural-language layer, Things style:
 *   "Book flights tomorrow #Travel @errand !!"
 */
export function parseQuickAdd(
  input: string,
  context: { projects: Project[]; tags: Tag[]; defaultProjectId?: string | null; defaultWhen?: When },
): QuickAddResult {
  let projectId = context.defaultProjectId ?? null
  let when: When = context.defaultWhen ?? null
  const tagIds: string[] = []
  const newTags: string[] = []
  let priority: Priority = 0
  const keep: string[] = []

  for (const rawToken of input.split(/\s+/)) {
    if (!rawToken.trim()) continue
    const token = rawToken.trim()

    if (token.startsWith('#') && token.length > 1) {
      const needle = token.slice(1).toLowerCase()
      const project = context.projects.find(
        (item) => item.title.toLowerCase() === needle || item.title.toLowerCase().startsWith(needle),
      )
      if (project) {
        projectId = project.id
        continue
      }
    }

    if (token.startsWith('@') && token.length > 1) {
      const needle = token.slice(1).toLowerCase()
      const tag = context.tags.find((item) => item.title.toLowerCase() === needle)
      if (tag) {
        if (!tagIds.includes(tag.id)) tagIds.push(tag.id)
      } else if (!newTags.some((title) => title.toLowerCase() === needle)) {
        newTags.push(token.slice(1))
      }
      continue
    }

    const lower = token.toLowerCase()
    if (PRIORITY[lower] !== undefined) {
      priority = PRIORITY[lower]
      continue
    }
    const day = /^(今天|今日|today|tod|明天|明日|tomorrow|tmr|后天)(?:上午|下午|晚上|早上|中午)?$/i.exec(
      token,
    )
    const dayWord = day ? day[1].toLowerCase() : null
    if (
      lower === 'today' ||
      lower === 'tod' ||
      dayWord === 'today' ||
      dayWord === 'tod' ||
      dayWord === '今天' ||
      dayWord === '今日'
    ) {
      when = dayKey()
      continue
    }
    if (
      lower === 'tomorrow' ||
      lower === 'tmr' ||
      dayWord === 'tomorrow' ||
      dayWord === 'tmr' ||
      dayWord === '明天' ||
      dayWord === '明日'
    ) {
      when = dayKey(new Date(Date.now() + 86_400_000))
      continue
    }
    if (dayWord === '后天') {
      when = dayKey(new Date(Date.now() + 2 * 86_400_000))
      continue
    }
    if (lower === 'someday' || token === '某天' || token === '以后') {
      when = 'someday'
      continue
    }

    keep.push(token)
  }

  return {
    title: keep.join(' ').trim(),
    projectId,
    tagIds,
    newTags,
    when,
    priority,
  }
}

/**
 * Stage 39 — a run row for a seat-driven autopilot pass.
 *
 * `agentId`/`agentName` carry the seat id (`pi` / `opencode`) rather than an
 * Agent Academy profile: the run is the CLI agent, and the Runs list has to say
 * so honestly.
 */
export function makeAgentRun(fields: Partial<AgentRun> & Pick<AgentRun, 'prompt'>): AgentRun {
  const stamp = nowIso()
  return {
    id: createId('run'),
    agentId: 'seat',
    agentName: 'seat',
    modelId: '',
    billing: 'free',
    role: 'worker',
    taskType: 'coding',
    taskId: null,
    projectId: null,
    status: 'running',
    errorCode: null,
    error: '',
    output: '',
    durationMs: 0,
    verification: null,
    startedAt: stamp,
    finishedAt: null,
    deletedAt: null,
    updatedAt: stamp,
    ...fields,
  }
}
