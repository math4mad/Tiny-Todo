// Stage 67 — a project carries its board history in `.ProjectTask/board.json`.
//
// `project.json` says *what* the project is; `board.json` is a portable history
// snapshot: tasks (including completed ones), their memos, proposals and the
// tags those tasks reference. Chat threads and agent runs stay local — they are
// conversation/runtime data, not the project's work history.
//
// The snapshot travels with the repository (git commit/push). A new clone only
// imports it when its app adopts the project for the first time; after that the
// clone's own `todo.db` + `todo.json` is authoritative, so importing never
// overwrites the new owner's later work.
import {
  byMemoOrder,
  byOrderThenCreated,
  byOrderThenTitle,
  byResolutionThenCreated,
  byReviewCommentThenCreated,
  byConsultationThenCreated,
  memoExcerpt,
  normalizeLibrary,
  normalizeMemo,
  normalizeProposal,
  normalizeResolution,
  normalizeTag,
  normalizeTask,
} from './library'
import { normalizeReviewComment } from './reviewComments'
import { normalizeConsultation } from './consultations'
import { PROJECT_DIR } from './projectFile'
import { tagKey } from './tags'
import {
  createId,
  LIBRARY_VERSION,
  type Consultation,
  type Library,
  type Memo,
  type Proposal,
  type ResolutionRecord,
  type ReviewComment,
  type Tag,
  type Task,
} from './types'

/** Hidden folder the app owns inside a project folder. */
export const PROJECT_BOARD_FILE_NAME = 'board.json'
/** Path relative to the project folder. */
export const PROJECT_BOARD_FILE = `${PROJECT_DIR}/${PROJECT_BOARD_FILE_NAME}`
/** Marker for the file format; a wrong `kind` is not silently imported. */
export const PROJECT_BOARD_KIND = 'tiny-todo-project-board'
/** Current schema version of `board.json`. */
export const PROJECT_BOARD_VERSION = 1

/**
 * What `.ProjectTask/board.json` contains.
 *
 * Tags use deterministic board refs (`preset:research` / `title:bug-fix`)
 * instead of the machine-local tag ids, so the same history exports to the
 * same bytes after being imported into another device's library.
 */
export interface ProjectBoardFile {
  kind: typeof PROJECT_BOARD_KIND
  version: number
  projectKey: string
  exportedAt: string
  libraryVersion: number
  tasks: Task[]
  memos: Memo[]
  proposals: Proposal[]
  resolutions: ResolutionRecord[]
  reviewComments: ReviewComment[]
  consultations: Consultation[]
  tags: Tag[]
}

export interface ProjectBoardImportResult {
  library: Library
  imported: {
    tasks: number
    memos: number
    proposals: number
    resolutions: number
    reviewComments: number
    consultations: number
    tags: number
  }
}

type AnyRecord = Record<string, unknown>

function record(value: unknown): AnyRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as AnyRecord) : null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function slug(value: unknown): string {
  return text(value).toLowerCase()
}

function asIso(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback
}

/**
 * Stable reference to a tag in a portable board file.
 *
 * Preset tags are matched by preset across devices (their titles are localized),
 * custom tags by their normalized title.
 */
export function boardTagRef(tag: Pick<Tag, 'id' | 'title' | 'preset'>): string {
  if (tag.preset) return `preset:${tag.preset}`
  const key = tagKey(tag.title)
  return `title:${key || tag.id}`
}

function latestStamp(
  tasks: Task[],
  memos: Memo[],
  proposals: Proposal[],
  resolutions: ResolutionRecord[],
  reviewComments: ReviewComment[],
  consultations: Consultation[],
  fallback: string,
): string {
  let latest = 0
  for (const item of [
    ...tasks,
    ...memos,
    ...proposals,
    ...resolutions,
    ...reviewComments,
    ...consultations,
  ]) {
    const parsed = Date.parse(item.updatedAt)
    if (Number.isFinite(parsed) && parsed > latest) latest = parsed
  }
  return latest > 0 ? new Date(latest).toISOString() : fallback
}

/**
 * Build the portable snapshot for one project, or `null` when it is unknown/deleted.
 *
 * Deleted entities are omitted: a handoff shows the history that exists now,
 * not tombstones from the previous owner's merge. Memo bodies are kept whole —
 * callers must pass the full library (the backend's stored copy), not the
 * summary payload the page holds.
 */
export function projectBoardFrom(
  library: Library,
  projectId: string,
  options: { exportedAt?: string } = {},
): ProjectBoardFile | null {
  const project = library.projects.find((item) => item.id === projectId && !item.deletedAt)
  if (!project) return null

  const tasks = library.tasks
    .filter((task) => task.projectId === projectId && !task.deletedAt)
    .sort(byOrderThenCreated)
  const taskIds = new Set(tasks.map((task) => task.id))
  const memos = library.memos
    .filter((memo) => memo.taskId !== null && taskIds.has(memo.taskId) && !memo.deletedAt)
    .sort(byMemoOrder)
  const proposals = library.proposals
    .filter((proposal) => proposal.projectId === projectId && !proposal.deletedAt)
    .sort(byOrderThenCreated)
  const resolutions = library.resolutions
    .filter((resolution) => resolution.projectId === projectId && !resolution.deletedAt)
    .sort(byResolutionThenCreated)
  const reviewComments = library.reviewComments
    .filter((comment) => comment.projectId === projectId && !comment.deletedAt)
    .sort(byReviewCommentThenCreated)
  const consultations = library.consultations
    .filter((consultation) => consultation.projectId === projectId && !consultation.deletedAt)
    .sort(byConsultationThenCreated)

  const tagsById = new Map(library.tags.filter((tag) => !tag.deletedAt).map((tag) => [tag.id, tag]))
  const tagRefs = new Map<string, string>()
  const boardTags = new Map<string, Tag>()
  for (const task of tasks) {
    for (const tagId of task.tagIds) {
      if (tagRefs.has(tagId)) continue
      const tag = tagsById.get(tagId)
      if (!tag) continue
      const ref = boardTagRef(tag)
      tagRefs.set(tagId, ref)
      if (!boardTags.has(ref)) boardTags.set(ref, { ...tag, id: ref })
    }
  }
  // `projectId` in the file is a placeholder for `projectKey`: local project
  // ids are generated per device when a folder is adopted, so exporting them
  // would make every clone's first re-export differ for no reason.
  const canonicalTasks = tasks.map((task) => ({
    ...task,
    projectId: project.key,
    tagIds: task.tagIds.map((id) => tagRefs.get(id) ?? id),
  }))
  const canonicalProposals = proposals.map((proposal) => ({
    ...proposal,
    projectId: project.key,
  }))
  const canonicalResolutions = resolutions.map((resolution) => ({
    ...resolution,
    projectId: project.key,
  }))
  const canonicalReviewComments = reviewComments.map((comment) => ({
    ...comment,
    projectId: project.key,
  }))
  const canonicalConsultations = consultations.map((consultation) => ({
    ...consultation,
    projectId: project.key,
  }))
  const tags = [...boardTags.values()].sort(byOrderThenTitle)

  return {
    kind: PROJECT_BOARD_KIND,
    version: PROJECT_BOARD_VERSION,
    projectKey: project.key,
    exportedAt:
      options.exportedAt ??
      latestStamp(
        tasks,
        memos,
        proposals,
        resolutions,
        reviewComments,
        consultations,
        project.updatedAt,
      ),
    libraryVersion: LIBRARY_VERSION,
    tasks: canonicalTasks,
    memos,
    proposals: canonicalProposals,
    resolutions: canonicalResolutions,
    reviewComments: canonicalReviewComments,
    consultations: canonicalConsultations,
    tags,
  }
}

function canonicalBoard(board: ProjectBoardFile): ProjectBoardFile {
  return {
    kind: PROJECT_BOARD_KIND,
    version: PROJECT_BOARD_VERSION,
    projectKey: board.projectKey,
    exportedAt: board.exportedAt,
    libraryVersion: board.libraryVersion,
    tasks: board.tasks
      .map((task) => normalizeTask(task as unknown as AnyRecord))
      .sort(byOrderThenCreated),
    memos: board.memos
      .map((memo, index) => normalizeMemo(memo as unknown as AnyRecord, index))
      .sort(byMemoOrder),
    proposals: board.proposals
      .map((proposal, index) => normalizeProposal(proposal as unknown as AnyRecord, index))
      .filter((proposal) => proposal.projectId.length > 0)
      .sort(byOrderThenCreated),
    resolutions: (board.resolutions ?? [])
      .map((resolution, index) =>
        normalizeResolution(resolution as unknown as AnyRecord, index),
      )
      .filter((resolution) => (resolution.projectId ?? '').length > 0)
      .sort(byResolutionThenCreated),
    reviewComments: (board.reviewComments ?? [])
      .map((comment, index) =>
        normalizeReviewComment(comment as unknown as AnyRecord, index),
      )
      .filter((comment) => (comment.projectId ?? '').length > 0 && comment.body.length > 0)
      .sort(byReviewCommentThenCreated),
    consultations: (board.consultations ?? [])
      .map((consultation, index) =>
        normalizeConsultation(consultation as unknown as AnyRecord, index),
      )
      .filter(
        (consultation) =>
          (consultation.projectId ?? '').length > 0 && consultation.question.length > 0,
      )
      .sort(byConsultationThenCreated),
    tags: board.tags
      .map((tag, index) => normalizeTag(tag as unknown as AnyRecord, index))
      .sort(byOrderThenTitle),
  }
}

/**
 * Stable JSON for git: two-space pretty printing, fixed top-level order and
 * sorted entity arrays, so a one-task edit only touches those few lines.
 */
export function serializeProjectBoard(board: ProjectBoardFile): string {
  const canonical = canonicalBoard(board)
  return `${JSON.stringify(canonical, null, 2)}\n`
}

function parseArray<T>(raw: unknown, parse: (value: AnyRecord, index: number) => T): T[] {
  if (!Array.isArray(raw)) return []
  return raw.filter(record).map(parse)
}

/** Read a `board.json` value (already `JSON.parse`d). Unknown formats return `null`. */
export function parseProjectBoard(raw: unknown): ProjectBoardFile | null {
  const source = record(raw)
  if (!source) return null
  if (source.kind !== PROJECT_BOARD_KIND) return null
  if (source.version !== PROJECT_BOARD_VERSION) return null
  const projectKey = slug(source.projectKey)
  if (!projectKey) return null

  const tasks = parseArray(source.tasks, (item) => normalizeTask(item)).filter(
    (task) => task.id.length > 0 && !task.deletedAt,
  )
  const memos = parseArray(source.memos, (item, index) => normalizeMemo(item, index)).filter(
    (memo) => memo.id.length > 0 && !memo.deletedAt,
  )
  const proposals = parseArray(source.proposals, (item, index) => normalizeProposal(item, index)).filter(
    (proposal) => proposal.id.length > 0 && proposal.projectId.length > 0 && !proposal.deletedAt,
  )
  const resolutions = parseArray(source.resolutions, (item, index) =>
    normalizeResolution(item, index),
  ).filter(
    (resolution) =>
      resolution.id.length > 0 &&
      (resolution.projectId ?? '').length > 0 &&
      !resolution.deletedAt,
  )
  const reviewComments = parseArray(source.reviewComments, (item, index) =>
    normalizeReviewComment(item, index),
  ).filter(
    (comment) =>
      comment.id.length > 0 &&
      (comment.projectId ?? '').length > 0 &&
      comment.body.length > 0 &&
      !comment.deletedAt,
  )
  const consultations = parseArray(source.consultations, (item, index) =>
    normalizeConsultation(item, index),
  ).filter(
    (consultation) =>
      consultation.id.length > 0 &&
      (consultation.projectId ?? '').length > 0 &&
      consultation.question.length > 0 &&
      !consultation.deletedAt,
  )
  const tags = parseArray(source.tags, (item, index) => normalizeTag(item, index)).filter(
    (tag) => tag.id.length > 0 && !tag.deletedAt,
  )

  return canonicalBoard({
    kind: PROJECT_BOARD_KIND,
    version: PROJECT_BOARD_VERSION,
    projectKey,
    exportedAt: asIso(source.exportedAt, ''),
    libraryVersion:
      typeof source.libraryVersion === 'number' && Number.isFinite(source.libraryVersion)
        ? source.libraryVersion
        : LIBRARY_VERSION,
    tasks,
    memos,
    proposals,
    resolutions,
    reviewComments,
    consultations,
    tags,
  })
}

function matchesBoardTag(local: Tag, boardTag: Tag): boolean {
  if (boardTag.id.startsWith('preset:')) {
    return local.preset === boardTag.id.slice('preset:'.length)
  }
  if (boardTag.id.startsWith('title:')) {
    return tagKey(local.title) === tagKey(boardTag.title)
  }
  return local.id === boardTag.id
}

/**
 * Merge an imported board into a library for a freshly adopted project.
 *
 * - The local `projectId` wins over the snapshot's machine-local id (a new clone
 *   generated its own `proj_…` when it adopted the folder).
 * - Task / memo / proposal ids and timestamps are preserved, so links and memo
 *   relationships from the previous owner keep working.
 * - Tags are matched to the local library by preset/title first; only genuinely
 *   unknown tags are created, with fresh local ids.
 * - Re-running it is idempotent: entity merge is last-write-wins by id.
 */
export function applyProjectBoard(
  library: Library,
  board: ProjectBoardFile,
  projectId: string,
  options: { now?: string; makeTagId?: () => string } = {},
): ProjectBoardImportResult {
  const empty: ProjectBoardImportResult = {
    library,
    imported: {
      tasks: 0,
      memos: 0,
      proposals: 0,
      resolutions: 0,
      reviewComments: 0,
      consultations: 0,
      tags: 0,
    },
  }
  const project = library.projects.find((item) => item.id === projectId && !item.deletedAt)
  if (!project) return empty
  if (slug(project.key) !== slug(board.projectKey)) return empty

  const now = options.now ?? new Date().toISOString()
  const makeTagId = options.makeTagId ?? (() => createId('tag'))
  const tagMap = new Map<string, string>()
  const newTags: Tag[] = []
  for (const boardTag of board.tags) {
    const existing = library.tags.find(
      (tag) => !tag.deletedAt && matchesBoardTag(tag, boardTag),
    )
    if (existing) {
      tagMap.set(boardTag.id, existing.id)
      continue
    }
    const created: Tag = {
      ...boardTag,
      id: makeTagId(),
      deletedAt: null,
    }
    newTags.push(created)
    tagMap.set(boardTag.id, created.id)
  }

  const tasks = board.tasks.map((task) => ({
    ...task,
    projectId,
    tagIds: task.tagIds.map((id) => tagMap.get(id) ?? id),
  }))
  const memos = board.memos.map((memo) => ({ ...memo }))
  const proposals = board.proposals.map((proposal) => ({ ...proposal, projectId }))
  const resolutions = board.resolutions.map((resolution) => ({ ...resolution, projectId }))
  const reviewComments = (board.reviewComments ?? []).map((comment) => ({
    ...comment,
    projectId,
  }))
  const consultations = (board.consultations ?? []).map((consultation) => ({
    ...consultation,
    projectId,
  }))

  const incoming = normalizeLibrary({
    version: library.version,
    tasks,
    memos,
    proposals,
    resolutions,
    reviewComments,
    consultations,
    tags: newTags,
    updatedAt: now,
  })
  const merged = mergeInto(library, incoming)
  return {
    library: merged,
    imported: {
      tasks: tasks.length,
      memos: memos.length,
      proposals: proposals.length,
      resolutions: resolutions.length,
      reviewComments: reviewComments.length,
      consultations: consultations.length,
      tags: newTags.length,
    },
  }
}

/** Local small merge call kept here so this module stays independent of UI code. */
function mergeInto(base: Library, incoming: Library): Library {
  // Importing only ever happens for a newly adopted project, and this mirrors
  // mergeLibraries' entity-id + updatedAt rule without touching global lists
  // (links, tags outside the project …) that a board file must not carry.
  const byId = <T extends { id: string; updatedAt: string }>(current: T[], next: T[]): T[] => {
    const map = new Map(current.map((item) => [item.id, item]))
    for (const item of next) {
      const existing = map.get(item.id)
      if (!existing) {
        map.set(item.id, item)
        continue
      }
      const a = Date.parse(existing.updatedAt)
      const b = Date.parse(item.updatedAt)
      if (!Number.isFinite(a) || (Number.isFinite(b) && b > a)) map.set(item.id, item)
    }
    return [...map.values()]
  }
  const merged = normalizeLibrary({
    ...base,
    tasks: byId(base.tasks, incoming.tasks),
    memos: mergeMemoBodies(base.memos, incoming.memos),
    proposals: byId(base.proposals, incoming.proposals),
    resolutions: byId(base.resolutions, incoming.resolutions),
    reviewComments: byId(base.reviewComments, incoming.reviewComments),
    consultations: byId(base.consultations, incoming.consultations),
    tags: byId(base.tags, incoming.tags),
    updatedAt: incoming.updatedAt,
  })
  return merged
}

function mergeMemoBodies(base: Memo[], incoming: Memo[]): Memo[] {
  const map = new Map(base.map((memo) => [memo.id, memo]))
  for (const memo of incoming) {
    const existing = map.get(memo.id)
    if (!existing) {
      map.set(memo.id, memo)
      continue
    }
    const a = Date.parse(existing.updatedAt)
    const b = Date.parse(memo.updatedAt)
    const winner =
      !Number.isFinite(a) || (Number.isFinite(b) && b > a) ? memo : existing
    const loser = winner === existing ? memo : existing
    map.set(
      memo.id,
      winner.bodyLoaded || !loser.bodyLoaded
        ? winner
        : { ...winner, body: loser.body, bodyLoaded: true, excerpt: winner.excerpt || memoExcerpt(loser.body) },
    )
  }
  return [...map.values()]
}
