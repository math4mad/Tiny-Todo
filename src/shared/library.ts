import {
  AGENT_ROLES,
  AGENT_TASK_TYPES,
  CHAT_ACTION_TYPES,
  LIBRARY_VERSION,
  type AgentModel,
  type AgentProfile,
  type AgentProvider,
  type AgentRole,
  type AgentRun,
  type AgentTaskType,
  AGENT_ERROR_CODES,
  type AgentErrorCode,
  type Area,
  type ChatAction,
  type ChatMessage,
  type Library,
  type KanbanStage,
  type LinkCategory,
  type McpServer,
  type McpTransport,
  type Memo,
  type Priority,
  type Project,
  type Proposal,
  type ProposalStatus,
  type RepoRef,
  type RoomAgentCard,
  type RoomBoard,
  type RoomPost,
  type RoomPostKind,
  type RoomPostRole,
  type RoomTopic,
  type RunVerification,
  type SkillLink,
  type Tag,
  type Task,
  type WebLink,
} from './types'
import { slugify } from './uri'
import { normalizeChatContextRefs } from './chatContext'
import { normalizeChatQuotes } from './chatQuote'
import { normalizeChatAttachments } from './chatAttachments'
import { normalizeChatTimeline } from './chatTimeline'
import { normalizeSuspendDays } from './suspend'
import { normalizeRoomPresetState } from '../lib/roomPresets'

const TOMBSTONE_TTL_DAYS = 60

/**
 * Canonical list order — the same comparators the entity adapters sort with.
 *
 * The page reads its library out of RTK adapters, which sort on `sortComparer`,
 * while a library read off disk arrives in whatever order it was written. If
 * `normalizeLibrary` kept the file order, the two would never be equal for the
 * same data: every save would come back "different", get merged back into the
 * page, and schedule the next save — an endless `syncStarted → syncSucceeded →
 * remoteMerged → remoteApplied` cycle. Sorting here makes both sides agree.
 */
export const byOrderThenCreated = <T extends { order: number; createdAt: string }>(a: T, b: T) =>
  a.order - b.order || a.createdAt.localeCompare(b.createdAt)

export const byOrderThenTitle = <T extends { order: number; title: string }>(a: T, b: T) =>
  a.order - b.order || a.title.localeCompare(b.title)

export const byMemoOrder = (a: Memo, b: Memo) =>
  Number(b.pinned) - Number(a.pinned) || a.order - b.order || a.createdAt.localeCompare(b.createdAt)

/** Chat is a timeline: oldest first, id breaks same-millisecond ties. */
export const byChatCreated = (a: ChatMessage, b: ChatMessage) =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)

/** Rows that are named rather than titled (providers, models, MCP servers). */
export const byOrderThenName = <T extends { order: number; name: string }>(a: T, b: T) =>
  a.order - b.order || a.name.localeCompare(b.name)

/** Newest run first; the board reads it like a logbook. */
export const byRunThenCreated = (a: AgentRun, b: AgentRun) =>
  b.startedAt.localeCompare(a.startedAt)

/** Models carry a display `label` instead of a name. */
export const byOrderThenLabel = <T extends { order: number; label: string }>(a: T, b: T) =>
  a.order - b.order || a.label.localeCompare(b.label)

/** Pinned links float to the top of their category, like memos do. */
export const byLinkOrder = (a: WebLink, b: WebLink) =>
  Number(b.pinned) - Number(a.pinned) || a.order - b.order || a.title.localeCompare(b.title)

/** 黑板镜像按时间排列：room / topic 只看创建时间。 */
export const byRoomCreated = (a: { createdAt: string }, b: { createdAt: string }) =>
  a.createdAt.localeCompare(b.createdAt)

/** 帖子是时间线：创建时间相同再用 id 稳定排序。 */
export const byRoomPostCreated = (
  a: { createdAt: string; id: string },
  b: { createdAt: string; id: string },
) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)

type AnyRecord = Record<string, unknown>

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function nullableStr(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function boolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function idArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  // A tag id twice on the same task is not a tag twice: merge two copies of the
  // same tag (or a preset adopted onto a hand-made one) and keep it singular.
  return [...new Set(value.filter((item): item is string => typeof item === 'string'))]
}

function isoOrNow(value: unknown): string {
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return value
  return new Date().toISOString()
}

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null
}

function stageOf(raw: AnyRecord, status: Task['status'], projectId: string | null, when: Task['when']): KanbanStage {
  if (raw.stage === 'inbox' || raw.stage === 'todo' || raw.stage === 'doing' || raw.stage === 'done') {
    return raw.stage
  }
  if (status !== 'open') return 'done'
  if (!projectId && !when) return 'inbox'
  return 'todo'
}

export function normalizeTask(raw: AnyRecord): Task {
  const checklist = Array.isArray(raw.checklist)
    ? raw.checklist.filter(isRecord).map((item, index) => ({
        id: str(item.id, `check_${index}`),
        title: str(item.title),
        done: boolean(item.done),
        // Stage 53 — 旧库没有这个字段：缺省即「建议满足」，不是必须标准。
        ...(item.required === true ? { required: true } : {}),
      }))
    : []

  const repeat = isRecord(raw.repeat)
    ? {
        freq: (['daily', 'weekly', 'monthly', 'yearly'] as const).includes(
          raw.repeat.freq as never,
        )
          ? (raw.repeat.freq as 'daily' | 'weekly' | 'monthly' | 'yearly')
          : 'weekly',
        interval: Math.max(1, num(raw.repeat.interval, 1)),
      }
    : null

  const status: Task['status'] =
    raw.status === 'completed' || raw.status === 'canceled' ? raw.status : 'open'
  const projectId = nullableStr(raw.projectId)
  const when: Task['when'] =
    raw.when === 'someday' || typeof raw.when === 'string' ? (raw.when as string) : null

  return {
    id: str(raw.id),
    title: str(raw.title, 'Untitled'),
    notes: str(raw.notes),
    status,
    stage: stageOf(raw, status, projectId, when),
    projectId,
    tagIds: idArray(raw.tagIds),
    when,
    deadline: nullableStr(raw.deadline),
    priority: [0, 1, 2, 3].includes(num(raw.priority)) ? (num(raw.priority) as Priority) : 0,
    checklist,
    repeat,
    pinned: boolean(raw.pinned),
    reviewAt: nullableStr(raw.reviewAt),
    reviewNote: str(raw.reviewNote),
    sourceTaskId: nullableStr(raw.sourceTaskId),
    sourceMemoId: nullableStr(raw.sourceMemoId),
    proposalId: nullableStr(raw.proposalId),
    order: num(raw.order),
    commit: str(raw.commit),
    machine: str(raw.machine),
    model: str(raw.model),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    completedAt: nullableStr(raw.completedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeMemo(raw: AnyRecord, index = 0): Memo {
  const body = str(raw.body)
  const bodyLoaded = typeof raw.bodyLoaded === 'boolean' ? raw.bodyLoaded : true
  return {
    id: str(raw.id),
    taskId: nullableStr(raw.taskId),
    title: str(raw.title, 'Untitled memo'),
    // A summary row never carries a body: keeping a stray one would make the
    // page and the backend disagree on every save (see memoBodies.ts).
    body: bodyLoaded ? body : '',
    bodyLoaded,
    excerpt: str(raw.excerpt) || memoExcerpt(body),
    pinned: boolean(raw.pinned),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

/**
 * Stage 49 — first lines of a memo body, markdown stripped.
 *
 * A memo's markdown is only read when the memo is opened; the task card, the
 * research panel and the save payload show this preview instead. It has to be
 * a pure function here (shared, no `src/lib` imports) so the page and the
 * backend compute the same string for the same body.
 */
export function memoExcerpt(body: string, limit = 160): string {
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/^\s*(-{3,}|\*{3,})\s*$/gm, ' ')
    .replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > limit ? `${text.slice(0, limit).trimEnd()}…` : text
}

/** A memo in summary form: preview kept, markdown dropped. */
export function memoSummary(memo: Memo): Memo {
  if (!memo.bodyLoaded) return memo
  return { ...memo, body: '', bodyLoaded: false, excerpt: memoExcerpt(memo.body) }
}

/**
 * The library as the page sees it: memo summaries only.
 *
 * `keep` is the library the caller already had. Bodies it holds are left
 * untouched, so a save response never makes the page drop (and immediately
 * re-fetch) a memo it is editing, and the page's serialized state still equals
 * what came back — otherwise every save would schedule the next one.
 */
export function withMemoSummaries(library: Library, keep?: Library): Library {
  const kept = keep
    ? new Set(keep.memos.filter((memo) => memo.bodyLoaded).map((memo) => memo.id))
    : null
  let changed = false
  const memos = library.memos.map((memo) => {
    if (kept?.has(memo.id) || !memo.bodyLoaded) return memo
    changed = true
    return memoSummary(memo)
  })
  return changed ? { ...library, memos } : library
}

function normalizeChatAction(raw: unknown): ChatAction | null {
  if (!isRecord(raw) || !(CHAT_ACTION_TYPES as readonly string[]).includes(str(raw.type))) return null
  return {
    type: str(raw.type) as ChatAction['type'],
    payload: isRecord(raw.payload) ? raw.payload : {},
  }
}

function normalizeChatMeta(raw: unknown): ChatMessage['meta'] {
  if (!isRecord(raw)) return null
  const meta = {
    runId: nullableStr(raw.runId) ?? undefined,
    modelId: nullableStr(raw.modelId) ?? undefined,
    errorCode: nullableStr(raw.errorCode) ?? undefined,
    // Stage 31 — which CLI seat answered, and its own session id
    seat: nullableStr(raw.seat) ?? undefined,
    sessionId: nullableStr(raw.sessionId) ?? undefined,
    // P0 — structured context chips attached to the message
    contextRefs: normalizeChatContextRefs(raw.contextRefs),
    // P1 — quotes, attachments and persisted seat tool/approval timeline
    quotes: normalizeChatQuotes(raw.quotes),
    attachments: normalizeChatAttachments(raw.attachments),
    timeline: normalizeChatTimeline(raw.timeline),
  }
  return Object.values(meta).some(Boolean) ? meta : null
}

export function normalizeChatMessage(raw: AnyRecord): ChatMessage {
  return {
    id: str(raw.id),
    taskId: nullableStr(raw.taskId),
    projectId: nullableStr(raw.projectId),
    sender: raw.sender === 'agent' ? 'agent' : 'user',
    content: str(raw.content),
    agentId: nullableStr(raw.agentId),
    agentName: str(raw.agentName),
    action: normalizeChatAction(raw.action),
    meta: normalizeChatMeta(raw.meta),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeRoomBoard(raw: AnyRecord): RoomBoard {
  return {
    id: str(raw.id),
    title: str(raw.title, 'Room'),
    source: str(raw.source),
    preset: normalizeRoomPresetState(raw.preset),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeRoomTopic(raw: AnyRecord, index = 0): RoomTopic {
  return {
    id: str(raw.id),
    roomId: str(raw.roomId),
    title: str(raw.title, `Topic ${index + 1}`),
    kind: raw.kind === 'request' ? 'request' : 'note',
    status: raw.status === 'resolved' ? 'resolved' : 'open',
    tags: idArray(raw.tags),
    createdBy: str(raw.createdBy, 'system'),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeRoomPost(raw: AnyRecord): RoomPost {
  const role: RoomPostRole =
    raw.role === 'human' || raw.role === 'agent' ? raw.role : 'system'
  const kind: RoomPostKind =
    raw.kind === 'request' || raw.kind === 'reply' || raw.kind === 'decision'
      ? raw.kind
      : 'note'
  const billing: RoomPost['billing'] =
    raw.billing === 'free' || raw.billing === 'paid' ? raw.billing : null
  return {
    id: str(raw.id),
    roomId: str(raw.roomId),
    topicId: str(raw.topicId),
    authorId: str(raw.authorId),
    authorName: str(raw.authorName),
    role,
    kind,
    body: str(raw.body),
    model: nullableStr(raw.model),
    provider: nullableStr(raw.provider),
    billing,
    durationMs: typeof raw.durationMs === 'number' && Number.isFinite(raw.durationMs) ? raw.durationMs : null,
    via:
      raw.via === 'strands' || raw.via === 'direct' || raw.via === 'surrogate'
        ? raw.via
        : null,
    error: nullableStr(raw.error),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeRoomAgentCard(raw: AnyRecord, index = 0): RoomAgentCard {
  const timeoutMs = num(raw.timeoutMs, 30_000)
  return {
    id: str(raw.id),
    roomId: str(raw.roomId),
    name: str(raw.name, `Agent ${index + 1}`),
    url: str(raw.url),
    description: str(raw.description),
    agentId: nullableStr(raw.agentId),
    skillId: nullableStr(raw.skillId),
    timeoutMs: Math.min(Math.max(timeoutMs, 1000), 120_000),
    provider: 'a2a',
    billing: raw.billing === 'paid' ? 'paid' : 'free',
    enabled: raw.enabled === undefined ? true : boolean(raw.enabled),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeSkillLink(raw: AnyRecord, index = 0): SkillLink {
  return {
    id: str(raw.id),
    skillId: str(raw.skillId),
    projectId: str(raw.projectId),
    note: str(raw.note),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeLinkCategory(raw: AnyRecord, index = 0): LinkCategory {
  return {
    id: str(raw.id),
    title: str(raw.title, 'Category'),
    color: str(raw.color, '#6d5efc'),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeWebLink(raw: AnyRecord, index = 0): WebLink {
  const accessMode: WebLink['accessMode'] =
    raw.accessMode === 'human-only' || raw.accessMode === 'api-endpoint'
      ? raw.accessMode
      : 'mcp-proxy'
  return {
    id: str(raw.id),
    categoryId: nullableStr(raw.categoryId),
    title: str(raw.title, 'Untitled link'),
    url: str(raw.url),
    notes: str(raw.notes),
    accessMode,
    pinned: boolean(raw.pinned),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeRepo(raw: unknown): RepoRef | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as AnyRecord
  const target = str(record.target).trim()
  if (!target) return null
  return { kind: record.kind === 'remote' ? 'remote' : 'local', target }
}


/* ── Agent configuration (Stage 10) ──────────────────────────────────────── */

function slug(raw: unknown, fallback: string): string {
  const value = str(raw)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return value || fallback
}

export function normalizeAgentProvider(raw: AnyRecord, index = 0): AgentProvider {
  const id = slug(raw.id, `provider-${index + 1}`)
  const displayName = str(raw.displayName).trim()
  const rawAccent = str(raw.accentColor).trim()
  const accentColor = /^#[0-9a-f]{6}$/i.test(rawAccent) ? rawAccent.toLowerCase() : undefined
  return {
    id,
    name: str(raw.name, id),
    kind: 'openai-compatible',
    baseURL: str(raw.baseURL, 'https://api.example.com/v1'),
    apiKeyEnv: str(raw.apiKeyEnv, `${id.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`),
    apiKeyRequired: boolean(raw.apiKeyRequired, true),
    ...(displayName ? { displayName } : {}),
    ...(accentColor ? { accentColor } : {}),
    builtin: boolean(raw.builtin),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

const EFFORT_VALUES = new Set(['low', 'medium', 'high'])

export function normalizeAgentModel(raw: AnyRecord, index = 0): AgentModel {
  const providerId = slug(raw.providerId, 'unknown')
  const providerModelId = str(raw.providerModelId) || str(raw.id).replace(/^[^/]+\//, '')
  const efforts: AgentModel['efforts'] = Array.isArray(raw.efforts)
    ? raw.efforts.filter(
        (value): value is 'low' | 'medium' | 'high' =>
          typeof value === 'string' && EFFORT_VALUES.has(value),
      )
    : undefined
  return {
    // the invariant that keeps call logs reconcilable with agent signatures
    id: `${providerId}/${providerModelId}`,
    providerId,
    providerModelId,
    label: str(raw.label, providerModelId || `model-${index + 1}`),
    billing: raw.billing === 'paid' ? 'paid' : 'free',
    contextWindow: Number(raw.contextWindow) > 0 ? Number(raw.contextWindow) : undefined,
    ...(efforts && efforts.length > 0 ? { efforts } : {}),
    ...(typeof raw.supportsReasoning === 'boolean' ? { supportsReasoning: raw.supportsReasoning } : {}),
    enabled: raw.enabled === undefined ? true : boolean(raw.enabled),
    builtin: boolean(raw.builtin),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeAgent(raw: AnyRecord, index = 0): AgentProfile {
  const role = (AGENT_ROLES as readonly string[]).includes(str(raw.role))
    ? (str(raw.role) as AgentRole)
    : 'worker'
  const taskType = (AGENT_TASK_TYPES as readonly string[]).includes(str(raw.taskType))
    ? (str(raw.taskType) as AgentTaskType)
    : 'coding'
  return {
    id: slug(raw.id, `agent-${index + 1}`),
    name: str(raw.name, `Agent ${index + 1}`),
    role,
    taskType,
    modelId: nullableStr(raw.modelId),
    systemPrompt: str(raw.systemPrompt),
    mcpServerIds: Array.isArray(raw.mcpServerIds) ? raw.mcpServerIds.map((value) => str(value)).filter(Boolean) : [],
    enabled: raw.enabled === undefined ? true : boolean(raw.enabled),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeMcpServer(raw: AnyRecord, index = 0): McpServer {
  const transport: McpTransport = raw.transport === 'stdio' ? 'stdio' : 'http'
  return {
    id: slug(raw.id, `mcp-${index + 1}`),
    name: str(raw.name, `MCP ${index + 1}`),
    transport,
    endpoint: str(raw.endpoint),
    args: Array.isArray(raw.args) ? raw.args.map((value) => str(value)).filter(Boolean) : [],
    tokenEnv: str(raw.tokenEnv),
    builtin: boolean(raw.builtin),
    enabled: raw.enabled === undefined ? true : boolean(raw.enabled),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

/** Stage 53 — 证据只接受元数据：压成一行、截断，计数不为负。 */
export function normalizeRunVerification(raw: unknown): RunVerification | null {
  if (!isRecord(raw)) return null
  const clean = (value: unknown, limit: number) =>
    String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
  const count = (value: unknown): number | null => {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : null
  }
  const commands = Array.isArray(raw.commands)
    ? raw.commands
        .filter(isRecord)
        .map((item) => ({
          command: clean(item.command, 300),
          exitCode: count(item.exitCode),
          summary: clean(item.summary, 200),
        }))
        .filter((item) => item.command.length > 0)
        .slice(0, 20)
    : []
  const tests = isRecord(raw.tests)
    ? {
        total: count(raw.tests.total),
        passed: count(raw.tests.passed),
        failed: count(raw.tests.failed),
        summary: clean(raw.tests.summary, 200),
      }
    : null
  const diff = isRecord(raw.diff)
    ? {
        files: count(raw.diff.files) ?? 0,
        insertions: count(raw.diff.insertions) ?? 0,
        deletions: count(raw.diff.deletions) ?? 0,
      }
    : null
  const source: RunVerification['source'] =
    raw.source === 'manual' || raw.source === 'git' ? raw.source : 'agent'
  return { commands, tests, diff, source, recordedAt: isoOrNow(raw.recordedAt) }
}

export function normalizeAgentRun(raw: AnyRecord, index = 0): AgentRun {
  const status: AgentRun['status'] =
    raw.status === 'ok' || raw.status === 'error' || raw.status === 'canceled' ? raw.status : 'running'
  const errorCode = (AGENT_ERROR_CODES as readonly string[]).includes(str(raw.errorCode))
    ? (str(raw.errorCode) as AgentErrorCode)
    : null
  return {
    id: str(raw.id, `run-${index + 1}`),
    agentId: str(raw.agentId),
    agentName: str(raw.agentName),
    modelId: str(raw.modelId),
    billing: raw.billing === 'paid' ? 'paid' : 'free',
    role: str(raw.role) as AgentRole,
    taskType: str(raw.taskType) as AgentTaskType,
    taskId: nullableStr(raw.taskId),
    projectId: nullableStr(raw.projectId),
    prompt: str(raw.prompt),
    status,
    errorCode,
    error: str(raw.error),
    output: str(raw.output),
    durationMs: num(raw.durationMs),
    verification: normalizeRunVerification(raw.verification),
    startedAt: isoOrNow(raw.startedAt),
    finishedAt: nullableStr(raw.finishedAt),
    deletedAt: nullableStr(raw.deletedAt),
    updatedAt: isoOrNow(raw.updatedAt),
  }
}

export function normalizeProject(raw: AnyRecord, index = 0): Project {
  const id = str(raw.id)
  const suspendedAt = nullableStr(raw.suspendedAt)
  const suspendedBy =
    raw.suspendedBy === 'auto' || raw.suspendedBy === 'manual'
      ? raw.suspendedBy
      : suspendedAt
        ? 'manual'
        : null
  return {
    id,
    key: slugify(str(raw.key) || str(raw.title), slugify(id, `p-${index + 1}`)),
    title: str(raw.title, 'Untitled project'),
    notes: str(raw.notes),
    areaId: nullableStr(raw.areaId),
    color: str(raw.color, '#6d5efc'),
    icon: str(raw.icon, 'list'),
    repo: normalizeRepo(raw.repo),
    suspendAfterDays: normalizeSuspendDays(raw.suspendAfterDays),
    suspendedAt,
    suspendedBy,
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    completedAt: nullableStr(raw.completedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

/** P0-6 — 同源任务聚合节点：一条来源线 + 一个中心目标。 */
export function normalizeProposal(raw: AnyRecord, index = 0): Proposal {
  const status: ProposalStatus =
    raw.status === 'active' || raw.status === 'done' || raw.status === 'archived'
      ? (raw.status as ProposalStatus)
      : 'drafting'
  return {
    id: str(raw.id),
    projectId: str(raw.projectId),
    title: str(raw.title, 'Untitled proposal'),
    goal: str(raw.goal),
    status,
    sourceLinks: Array.isArray(raw.sourceLinks)
      ? raw.sourceLinks.filter((link): link is string => typeof link === 'string' && link.length > 0)
      : [],
    parentProposalId: nullableStr(raw.parentProposalId),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeArea(raw: AnyRecord, index = 0): Area {
  return {
    id: str(raw.id),
    title: str(raw.title, 'Untitled area'),
    color: str(raw.color, '#8e8e93'),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

export function normalizeTag(raw: AnyRecord, index = 0): Tag {
  return {
    id: str(raw.id),
    title: str(raw.title, 'tag'),
    color: str(raw.color, '#30b0c7'),
    preset: nullableStr(raw.preset),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

/** Coerce anything that came off disk (or a stale file) into a valid library. */
export function normalizeLibrary(raw: unknown): Library {
  if (!isRecord(raw)) {
    return {
      version: LIBRARY_VERSION,
      tasks: [],
      memos: [],
      chatMessages: [],
      projects: [],
      areas: [],
      tags: [],
      skillLinks: [],
      linkCategories: [],
      links: [],
      agentProviders: [],
      agentModels: [],
      agents: [],
      mcpServers: [],
      agentRuns: [],
      proposals: [],
      rooms: [],
      roomTopics: [],
      roomPosts: [],
      roomAgentCards: [],
      billingPolicy: 'any',
      linksSeededAt: null,
      agentsSeededAt: null,
      tagsSeededAt: null,
      updatedAt: new Date(0).toISOString(),
    }
  }

  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks.filter(isRecord).map(normalizeTask).filter((task) => task.id.length > 0)
    : []
  const memos = Array.isArray(raw.memos)
    ? raw.memos
        .filter(isRecord)
        .map((memo, index) => normalizeMemo(memo, index))
        .filter((memo) => memo.id.length > 0)
    : []
  const chatMessages = Array.isArray(raw.chatMessages)
    ? raw.chatMessages
        .filter(isRecord)
        .map(normalizeChatMessage)
        .filter((message) => message.id.length > 0 && (message.taskId || message.projectId))
    : []
  const projects = Array.isArray(raw.projects)
    ? raw.projects
        .filter(isRecord)
        .map((project, index) => normalizeProject(project, index))
        .filter((project) => project.id.length > 0)
    : []
  dedupeKeys(projects)
  const areas = Array.isArray(raw.areas)
    ? raw.areas
        .filter(isRecord)
        .map((area, index) => normalizeArea(area, index))
        .filter((area) => area.id.length > 0)
    : []
  const tags = Array.isArray(raw.tags)
    ? raw.tags
        .filter(isRecord)
        .map((tag, index) => normalizeTag(tag, index))
        .filter((tag) => tag.id.length > 0)
    : []
  const proposals = Array.isArray(raw.proposals)
    ? raw.proposals
        .filter(isRecord)
        .map((proposal, index) => normalizeProposal(proposal, index))
        .filter((proposal) => proposal.id.length > 0)
    : []
  const skillLinks = Array.isArray(raw.skillLinks)
    ? raw.skillLinks
        .filter(isRecord)
        .map((link, index) => normalizeSkillLink(link, index))
        .filter((link) => link.id.length > 0 && link.skillId.length > 0)
    : []
  const linkCategories = Array.isArray(raw.linkCategories)
    ? raw.linkCategories
        .filter(isRecord)
        .map((category, index) => normalizeLinkCategory(category, index))
        .filter((category) => category.id.length > 0)
    : []
  const links = Array.isArray(raw.links)
    ? raw.links
        .filter(isRecord)
        .map((link, index) => normalizeWebLink(link, index))
        .filter((link) => link.id.length > 0 && link.url.length > 0)
    : []
  const agentProviders = Array.isArray(raw.agentProviders)
    ? raw.agentProviders
        .filter(isRecord)
        .map((provider, index) => normalizeAgentProvider(provider, index))
        .filter((provider) => provider.id.length > 0)
    : []
  const agentModels = Array.isArray(raw.agentModels)
    ? raw.agentModels
        .filter(isRecord)
        .map((model, index) => normalizeAgentModel(model, index))
        .filter((model) => model.providerModelId.length > 0)
    : []
  const agents = Array.isArray(raw.agents)
    ? raw.agents
        .filter(isRecord)
        .map((agent, index) => normalizeAgent(agent, index))
        .filter((agent) => agent.id.length > 0)
    : []
  const agentRuns = Array.isArray(raw.agentRuns)
    ? raw.agentRuns
        .filter(isRecord)
        .map((run, index) => normalizeAgentRun(run, index))
        .filter((run) => run.id.length > 0 && run.agentId.length > 0)
    : []
  const mcpServers = Array.isArray(raw.mcpServers)
    ? raw.mcpServers
        .filter(isRecord)
        .map((server, index) => normalizeMcpServer(server, index))
        .filter((server) => server.id.length > 0)
    : []
  const rooms = Array.isArray(raw.rooms)
    ? raw.rooms.filter(isRecord).map(normalizeRoomBoard).filter((room) => room.id.length > 0)
    : []
  const roomTopics = Array.isArray(raw.roomTopics)
    ? raw.roomTopics
        .filter(isRecord)
        .map((topic, index) => normalizeRoomTopic(topic, index))
        .filter((topic) => topic.id.length > 0)
    : []
  const roomPosts = Array.isArray(raw.roomPosts)
    ? raw.roomPosts.filter(isRecord).map(normalizeRoomPost).filter((post) => post.id.length > 0)
    : []
  const roomAgentCards = Array.isArray(raw.roomAgentCards)
    ? raw.roomAgentCards
        .filter(isRecord)
        .map((card, index) => normalizeRoomAgentCard(card, index))
        .filter((card) => card.id.length > 0)
    : []

  return {
    version: LIBRARY_VERSION,
    tasks: pruneTombstones(tasks).sort(byOrderThenCreated),
    memos: pruneTombstones(memos).sort(byMemoOrder),
    chatMessages: pruneTombstones(chatMessages).sort(byChatCreated),
    projects: pruneTombstones(projects).sort(byOrderThenCreated),
    areas: pruneTombstones(areas).sort(byOrderThenCreated),
    tags: pruneTombstones(tags).sort(byOrderThenTitle),
    proposals: pruneTombstones(proposals).sort(byOrderThenCreated),
    skillLinks: pruneTombstones(skillLinks).sort(byOrderThenCreated),
    linkCategories: pruneTombstones(linkCategories).sort(byOrderThenTitle),
    links: pruneTombstones(links).sort(byLinkOrder),
    agentProviders: pruneTombstones(agentProviders).sort(byOrderThenName),
    agentModels: pruneTombstones(agentModels).sort(byOrderThenLabel),
    agents: pruneTombstones(agents).sort(byOrderThenCreated),
    mcpServers: pruneTombstones(mcpServers).sort(byOrderThenName),
  agentRuns: pruneTombstones(agentRuns).sort(byRunThenCreated),
    rooms: pruneTombstones(rooms).sort(byRoomCreated),
    roomTopics: pruneTombstones(roomTopics).sort(byRoomCreated),
    roomPosts: pruneTombstones(roomPosts).sort(byRoomPostCreated),
    roomAgentCards: pruneTombstones(roomAgentCards).sort(byRoomCreated),
    billingPolicy: raw.billingPolicy === 'strict' ? 'strict' : 'any',
    linksSeededAt: nullableStr(raw.linksSeededAt),
    agentsSeededAt: nullableStr(raw.agentsSeededAt),
    tagsSeededAt: nullableStr(raw.tagsSeededAt),
    updatedAt: isoOrNow(raw.updatedAt),
  }
}

/** Project keys address `tiny-todo://projects/<key>`; keep them unique. */
function dedupeKeys(projects: Project[]): void {
  const seen = new Map<string, number>()
  for (const project of projects) {
    const base = project.key
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    if (count > 0) project.key = `${base}-${count + 1}`
  }
}

function pruneTombstones<T extends { deletedAt: string | null }>(items: T[]): T[] {
  const cutoff = Date.now() - TOMBSTONE_TTL_DAYS * 86_400_000
  return items.filter((item) => !item.deletedAt || Date.parse(item.deletedAt) > cutoff)
}

function newer<T extends { updatedAt: string }>(a: T, b: T): T {
  const aTime = Date.parse(a.updatedAt)
  const bTime = Date.parse(b.updatedAt)
  if (Number.isNaN(aTime)) return b
  if (Number.isNaN(bTime)) return a
  return bTime > aTime ? b : a
}

function mergeList<T extends { id: string; updatedAt: string }>(base: T[], incoming: T[]): T[] {
  const byId = new Map<string, T>()
  for (const item of base) byId.set(item.id, item)
  for (const item of incoming) {
    const existing = byId.get(item.id)
    byId.set(item.id, existing ? newer(existing, item) : item)
  }
  return [...byId.values()]
}

/**
 * Memo merge, with the one rule the generic list merge cannot express: a
 * summary must never beat the body it left behind.
 *
 * The page saves summaries, so its row is often *newer* than the disk's full
 * one (a re-pin, a retitle). Taking the newer row wholesale would blank the
 * markdown in the database — the very thing Stage 49 exists to keep there.
 * Adopt the loser's body, keep the winner's metadata.
 */
function mergeMemos(base: Memo[], incoming: Memo[]): Memo[] {
  const byId = new Map<string, Memo>()
  for (const memo of base) byId.set(memo.id, memo)
  for (const memo of incoming) {
    const existing = byId.get(memo.id)
    if (!existing) {
      byId.set(memo.id, memo)
      continue
    }
    const winner = newer(existing, memo)
    const other = winner === existing ? memo : existing
    if (winner.bodyLoaded || !other.bodyLoaded) {
      byId.set(memo.id, winner)
      continue
    }
    byId.set(memo.id, {
      ...winner,
      body: other.body,
      bodyLoaded: true,
      excerpt: winner.excerpt || other.excerpt,
    })
  }
  return [...byId.values()]
}

/**
 * Item-level last-write-wins merge. Used in the page when iCloud hands us a
 * file written elsewhere, and in the backend before every save so a write
 * can never silently drop tasks another device added.
 */
export function mergeLibraries(base: Library, incoming: Library): Library {
  const a = normalizeLibrary(base)
  const b = normalizeLibrary(incoming)

  const updatedA = Date.parse(a.updatedAt) || 0
  const updatedB = Date.parse(b.updatedAt) || 0

  return normalizeLibrary({
    version: LIBRARY_VERSION,
    tasks: mergeList(a.tasks, b.tasks),
    memos: mergeMemos(a.memos, b.memos),
    chatMessages: mergeList(a.chatMessages, b.chatMessages),
    projects: mergeList(a.projects, b.projects),
    areas: mergeList(a.areas, b.areas),
    tags: mergeList(a.tags, b.tags),
    proposals: mergeList(a.proposals, b.proposals),
    skillLinks: mergeList(a.skillLinks, b.skillLinks),
    linkCategories: mergeList(a.linkCategories, b.linkCategories),
    links: mergeList(a.links, b.links),
    agentProviders: mergeList(a.agentProviders, b.agentProviders),
    agentModels: mergeList(a.agentModels, b.agentModels),
    agents: mergeList(a.agents, b.agents),
    mcpServers: mergeList(a.mcpServers, b.mcpServers),
    agentRuns: mergeList(a.agentRuns, b.agentRuns),
    rooms: mergeList(a.rooms, b.rooms),
    roomTopics: mergeList(a.roomTopics, b.roomTopics),
    roomPosts: mergeList(a.roomPosts, b.roomPosts),
    roomAgentCards: mergeList(a.roomAgentCards, b.roomAgentCards),
    // a single switch: whoever changed it last wins, like any scalar
    billingPolicy: b.billingPolicy,
    // Seeding is a one-way latch: once either side has written the starter
    // catalog, a device that never seeded must not lay it down again.
    linksSeededAt: a.linksSeededAt ?? b.linksSeededAt,
    agentsSeededAt: a.agentsSeededAt ?? b.agentsSeededAt,
    tagsSeededAt: a.tagsSeededAt ?? b.tagsSeededAt,
    updatedAt: new Date(Math.max(updatedA, updatedB)).toISOString(),
  })
}
