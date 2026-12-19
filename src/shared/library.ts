import {
  AGENT_ERROR_CODES,
  LIBRARY_VERSION,
  type AgentErrorCode,
  type AgentRun,
  type Area,
  type Consultation,
  type KanbanStage,
  type Library,
  type LinkCategory,
  type Memo,
  type Priority,
  type Project,
  type Proposal,
  type ProposalStatus,
  type RepoRef,
  type InterventionRecord,
  type ReviewComment,
  type ResolutionDecision,
  type ResolutionGrade,
  type ResolutionKind,
  type ResolutionRecord,
  type ResolutionSnapshot,
  RUN_FAILURE_FILE_LIMIT,
  RUN_FAILURE_LIMIT,
  RUN_FAILURE_MESSAGE_LIMIT,
  RUN_FAILURE_NAME_LIMIT,
  type RunVerification,
  type SkillLink,
  type Tag,
  type Task,
  type WebLink,
} from './types'
import { slugify } from './uri'
import { normalizeSuspendDays } from './suspend'
import { normalizeRunManifest } from './runManifest'
import { normalizeRunProgress } from './runProgress'
import { normalizeReviewComment } from './reviewComments'
import { normalizeConsultation } from './consultations'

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

/** Newest run first; the board reads it like a logbook. */
export const byRunThenCreated = (a: AgentRun, b: AgentRun) =>
  b.startedAt.localeCompare(a.startedAt)

/** Newest decision first; ties broken by id so normalization is deterministic. */
export const byResolutionThenCreated = (a: ResolutionRecord, b: ResolutionRecord) =>
  b.decidedAt.localeCompare(a.decidedAt) ||
  b.createdAt.localeCompare(a.createdAt) ||
  a.id.localeCompare(b.id)

/** Review comments in thread order; ties broken by id. */
export const byReviewCommentThenCreated = (a: ReviewComment, b: ReviewComment) =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)

/** Consultations oldest first; ties broken by id. */
export const byConsultationThenCreated = (a: Consultation, b: Consultation) =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)

/** Pinned links float to the top of their category, like memos do. */
export const byLinkOrder = (a: WebLink, b: WebLink) =>
  Number(b.pinned) - Number(a.pinned) || a.order - b.order || a.title.localeCompare(b.title)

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
    branch: str(raw.branch),
    worktree: str(raw.worktree),
    stageUri: str(raw.stageUri),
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
  const failures = Array.isArray(raw.failures)
    ? raw.failures
        .filter(isRecord)
        .map((item) => {
          const lineValue = Number(item.line)
          const line = Number.isFinite(lineValue) && lineValue > 0 ? Math.trunc(lineValue) : null
          return {
            name: clean(item.name, RUN_FAILURE_NAME_LIMIT),
            file: clean(item.file, RUN_FAILURE_FILE_LIMIT),
            line,
            message: clean(item.message, RUN_FAILURE_MESSAGE_LIMIT),
          }
        })
        .filter((item) => item.name.length > 0)
        .slice(0, RUN_FAILURE_LIMIT)
    : []
  const source: RunVerification['source'] =
    raw.source === 'manual' || raw.source === 'git' || raw.source === 'run'
      ? raw.source
      : 'agent'
  const manifest = normalizeRunManifest(raw.manifest)
  const verification: RunVerification = {
    commands,
    tests,
    diff,
    failures,
    source,
    recordedAt: isoOrNow(raw.recordedAt),
  }
  if (manifest) verification.manifest = manifest
  return verification
}

export function normalizeAgentRun(raw: AnyRecord, index = 0): AgentRun {
  const status: AgentRun['status'] =
    raw.status === 'ok' || raw.status === 'error' || raw.status === 'canceled' ? raw.status : 'running'
  const errorCode = (AGENT_ERROR_CODES as readonly string[]).includes(str(raw.errorCode))
    ? (str(raw.errorCode) as AgentErrorCode)
    : null
  const progress = normalizeRunProgress(raw.progress, isoOrNow(raw.updatedAt))
  const run: AgentRun = {
    id: str(raw.id, `run-${index + 1}`),
    agentId: str(raw.agentId, 'pi'),
    agentName: str(raw.agentName, 'pi'),
    modelId: str(raw.modelId),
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
  if (progress) run.progress = progress
  return run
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
    raw.status === 'backlog' ||
    raw.status === 'active' ||
    raw.status === 'done' ||
    raw.status === 'archived'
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
  const preset = nullableStr(raw.preset)
  return {
    id: str(raw.id),
    title: str(raw.title, 'tag'),
    color: str(raw.color, '#30b0c7'),
    preset,
    // Old preset tags predate pinning: keep them pinned by default; an explicit
    // stored false (user unpinned) still wins.
    pinned: typeof raw.pinned === 'boolean' ? raw.pinned : Boolean(preset),
    order: num(raw.order, index),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
}

/** Stage 78 — 基线快照规范化：只保留计数 / id 元数据，旧记录返回 undefined。 */
function normalizeResolutionSnapshot(raw: unknown): ResolutionSnapshot | undefined {
  if (!isRecord(raw)) return undefined
  const count = (value: unknown): number | null => {
    if (value === null || value === undefined) return null
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : null
  }
  const checklistDone = Array.isArray(raw.checklistDone)
    ? raw.checklistDone.filter((item): item is string => typeof item === 'string').slice(0, 500)
    : []
  return {
    checklistDone,
    checklistTotal: count(raw.checklistTotal) ?? checklistDone.length,
    requiredTotal: count(raw.requiredTotal) ?? 0,
    requiredMet: count(raw.requiredMet) ?? 0,
    commit: str(raw.commit).trim().slice(0, 200),
    runId: nullableStr(raw.runId),
    evidenceRecordedAt: nullableStr(raw.evidenceRecordedAt),
    testsPassed: count(raw.testsPassed),
    testsTotal: count(raw.testsTotal),
    testsFailed: count(raw.testsFailed),
    diffFiles: count(raw.diffFiles),
    diffInsertions: count(raw.diffInsertions),
    diffDeletions: count(raw.diffDeletions),
  }
}

/** Stage 81 — 人工介入元数据规范化；旧记录 / 非法形状返回 undefined。 */
function normalizeInterventionRecord(raw: unknown): InterventionRecord | undefined {
  if (!isRecord(raw)) return undefined
  const target = str(raw.target).trim().slice(0, 200)
  if (!target) return undefined
  return {
    target,
    beforeHash: str(raw.beforeHash).trim().slice(0, 80),
    afterHash: str(raw.afterHash).trim().slice(0, 80),
    intent: str(raw.intent).trim().slice(0, 500),
    linkedCommentId: nullableStr(raw.linkedCommentId),
    updatesExecutedPlan: raw.updatesExecutedPlan === true,
  }
}

/** Stage 77 — 决议记录规范化；旧库没有这个字段，一律得到空数组。 */
export function normalizeResolution(raw: AnyRecord, index = 0): ResolutionRecord {
  const kind: ResolutionKind =
    raw.kind === 'review-return' ||
    raw.kind === 'proposal-close' ||
    raw.kind === 'divergence-accepted' ||
    raw.kind === 'human-intervention' ||
    raw.kind === 'consult-answered'
      ? raw.kind
      : 'review-accept'
  const decision: ResolutionDecision =
    raw.decision === 'returned' ||
    raw.decision === 'closed' ||
    raw.decision === 'accepted' ||
    raw.decision === 'answered'
      ? raw.decision
      : kind === 'review-return'
        ? 'returned'
        : kind === 'proposal-close'
          ? 'closed'
          : kind === 'consult-answered'
            ? 'answered'
            : 'accepted'
  const grade: ResolutionGrade | null =
    raw.grade === 'complete' ||
    raw.grade === 'mostly-complete' ||
    raw.grade === 'needs-rework' ||
    raw.grade === 'needs-human'
      ? raw.grade
      : null
  const decidedAt = isoOrNow(raw.decidedAt)
  const snapshot = normalizeResolutionSnapshot(raw.snapshot)
  const intervention = normalizeInterventionRecord(raw.intervention)
  const record: ResolutionRecord = {
    id: str(raw.id, `resolution-${index + 1}`),
    kind,
    projectId: nullableStr(raw.projectId),
    taskId: nullableStr(raw.taskId),
    proposalId: nullableStr(raw.proposalId),
    runId: nullableStr(raw.runId),
    grade,
    evidence: normalizeRunVerification(raw.evidence),
    decision,
    note: str(raw.note),
    decidedBy: 'human',
    decidedAt,
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
    deletedAt: nullableStr(raw.deletedAt),
  }
  if (snapshot) record.snapshot = snapshot
  if (intervention) record.intervention = intervention
  return record
}

/** Coerce anything that came off disk (or a stale file) into a valid library. */
export function normalizeLibrary(raw: unknown): Library {
  if (!isRecord(raw)) {
    return {
      version: LIBRARY_VERSION,
      tasks: [],
      memos: [],
      projects: [],
      areas: [],
      tags: [],
      skillLinks: [],
      linkCategories: [],
      links: [],
      agentRuns: [],
      proposals: [],
      resolutions: [],
      reviewComments: [],
      consultations: [],
      linksSeededAt: null,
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
  const agentRuns = Array.isArray(raw.agentRuns)
    ? raw.agentRuns
        .filter(isRecord)
        .map((run, index) => normalizeAgentRun(run, index))
        .filter((run) => run.id.length > 0)
    : []
  const resolutions = Array.isArray(raw.resolutions)
    ? raw.resolutions
        .filter(isRecord)
        .map((resolution, index) => normalizeResolution(resolution, index))
        .filter((resolution) => resolution.id.length > 0)
    : []
  const reviewComments = Array.isArray(raw.reviewComments)
    ? raw.reviewComments
        .filter(isRecord)
        .map((comment, index) => normalizeReviewComment(comment, index))
        .filter((comment) => comment.id.length > 0 && comment.body.length > 0)
    : []
  const consultations = Array.isArray(raw.consultations)
    ? raw.consultations
        .filter(isRecord)
        .map((consultation, index) => normalizeConsultation(consultation, index))
        .filter((consultation) => consultation.id.length > 0 && consultation.question.length > 0)
    : []

  return {
    version: LIBRARY_VERSION,
    tasks: pruneTombstones(tasks).sort(byOrderThenCreated),
    memos: pruneTombstones(memos).sort(byMemoOrder),
    projects: pruneTombstones(projects).sort(byOrderThenCreated),
    areas: pruneTombstones(areas).sort(byOrderThenCreated),
    tags: pruneTombstones(tags).sort(byOrderThenTitle),
    proposals: pruneTombstones(proposals).sort(byOrderThenCreated),
    skillLinks: pruneTombstones(skillLinks).sort(byOrderThenCreated),
    linkCategories: pruneTombstones(linkCategories).sort(byOrderThenTitle),
    links: pruneTombstones(links).sort(byLinkOrder),
    agentRuns: pruneTombstones(agentRuns).sort(byRunThenCreated),
    resolutions: pruneTombstones(resolutions).sort(byResolutionThenCreated),
    reviewComments: pruneTombstones(reviewComments).sort(byReviewCommentThenCreated),
    consultations: pruneTombstones(consultations).sort(byConsultationThenCreated),
    linksSeededAt: nullableStr(raw.linksSeededAt),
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
    projects: mergeList(a.projects, b.projects),
    areas: mergeList(a.areas, b.areas),
    tags: mergeList(a.tags, b.tags),
    proposals: mergeList(a.proposals, b.proposals),
    skillLinks: mergeList(a.skillLinks, b.skillLinks),
    linkCategories: mergeList(a.linkCategories, b.linkCategories),
    links: mergeList(a.links, b.links),
    agentRuns: mergeList(a.agentRuns, b.agentRuns),
    resolutions: mergeList(a.resolutions, b.resolutions),
    reviewComments: mergeList(a.reviewComments, b.reviewComments),
    consultations: mergeList(a.consultations, b.consultations),
    // Seeding is a one-way latch: once either side has written the starter
    // catalog, a device that never seeded must not lay it down again.
    linksSeededAt: a.linksSeededAt ?? b.linksSeededAt,
    tagsSeededAt: a.tagsSeededAt ?? b.tagsSeededAt,
    updatedAt: new Date(Math.max(updatedA, updatedB)).toISOString(),
  })
}
