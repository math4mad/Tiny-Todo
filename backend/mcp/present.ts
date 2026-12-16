/**
 * Wire shapes and lookups shared by every tool domain: presenters turn library
 * records into the JSON agents read, and the find/resolve helpers map the
 * loose references (`train`, a uri, a title) onto ids.
 */
import {
  createId,
  type ChatMessage,
  type Library,
  type Memo,
  type Priority,
  type Project,
  type Proposal,
  type RepoRef,
  type RoomAgentCard,
  type RoomBoard,
  type RoomPost,
  type RoomTopic,
  type Task,
  type WebLink,
} from '../../src/shared/types'
import { tagKey } from '../../src/shared/tags'
import { proposalProgress } from '../../src/shared/proposals'
import { memoUri, parseTodoUri, projectRef, projectUri, proposalUri, taskUri } from '../../src/shared/uri'
import { skillUri, type SkillCatalog, type SkillEntry } from '../../src/shared/skills'

export const nowIso = () => new Date().toISOString()

export function dayKey(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function resolveWhen(value: unknown): Task['when'] {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') return null
  const text = value.trim().toLowerCase()
  if (text === 'someday') return 'someday'
  if (text === 'today') return dayKey()
  if (text === 'tomorrow') return dayKey(new Date(Date.now() + 86_400_000))
  if (text === 'yesterday') return dayKey(new Date(Date.now() - 86_400_000))
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const parsed = Date.parse(text)
  return Number.isNaN(parsed) ? null : dayKey(new Date(parsed))
}

export function resolveDate(value: unknown): string | null {
  const key = resolveWhen(value)
  return key === 'someday' ? null : key
}

export function resolveStage(value: unknown): Task['stage'] | null {
  return value === 'inbox' || value === 'todo' || value === 'doing' || value === 'done'
    ? value
    : null
}

export function resolvePriority(value: unknown): Priority | null {
  const n = typeof value === 'string' ? Number(value) : value
  return n === 0 || n === 1 || n === 2 || n === 3 ? (n as Priority) : null
}

export const TASK_VIEWS = new Set(['inbox', 'today', 'upcoming', 'anytime', 'someday', 'logbook'])

export function isOpen(task: Task): boolean {
  return task.status === 'open' && !task.deletedAt
}

export function taskIsToday(task: Task): boolean {
  const today = dayKey()
  if (!isOpen(task)) return false
  if (task.when === 'someday') return false
  if (typeof task.when === 'string' && task.when <= today) return true
  return Boolean(task.deadline && task.deadline <= today)
}

/** Shape a task for the wire: readable, but with everything an agent needs. */
export function presentTask(library: Library, task: Task) {
  const project = task.projectId
    ? library.projects.find((item) => item.id === task.projectId && !item.deletedAt)
    : undefined
  const tags = task.tagIds
    .map((id) => library.tags.find((tag) => tag.id === id && !tag.deletedAt))
    .filter((tag): tag is NonNullable<typeof tag> => Boolean(tag))
    .map((tag) => tag.title)

  return {
    id: task.id,
    title: task.title,
    notes: task.notes,
    status: task.status,
    stage: task.stage,
    pinned: task.pinned,
    reviewAt: task.reviewAt,
    reviewNote: task.reviewNote,
    sourceTaskId: task.sourceTaskId,
    sourceMemoId: task.sourceMemoId,
    proposalId: task.proposalId,
    proposal: task.proposalId
      ? (library.proposals.find(
          (proposal) => proposal.id === task.proposalId && !proposal.deletedAt,
        )?.title ?? null)
      : null,
    project: project ? project.title : null,
    projectId: task.projectId,
    projectKey: project ? projectRef(project) : null,
    uri: taskUri(project ?? null, task.id),
    area: project?.areaId
      ? (library.areas.find((area) => area.id === project.areaId && !area.deletedAt)?.title ?? null)
      : null,
    tags,
    when: task.when,
    deadline: task.deadline,
    priority: task.priority,
    checklist: task.checklist,
    repeat: task.repeat,
    commit: task.commit,
    machine: task.machine,
    model: task.model,
    memoCount: library.memos.filter((memo) => memo.taskId === task.id && !memo.deletedAt).length,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    completedAt: task.completedAt,
  }
}

/**
 * P0-6 — a proposal on the wire: the node plus its derived progress and the
 * ids of the cards that point at it, so an agent can verify attribution
 * without a second call.
 */
export function presentProposal(library: Library, proposal: Proposal) {
  const progress = proposalProgress(library, proposal.id)
  const project = library.projects.find(
    (item) => item.id === proposal.projectId && !item.deletedAt,
  )
  const parent = proposal.parentProposalId
    ? library.proposals.find(
        (item) => item.id === proposal.parentProposalId && !item.deletedAt,
      )
    : undefined
  return {
    id: proposal.id,
    title: proposal.title,
    goal: proposal.goal,
    status: proposal.status,
    project: project ? project.title : null,
    projectId: proposal.projectId,
    uri: project ? proposalUri(project, proposal.id) : null,
    sourceLinks: proposal.sourceLinks,
    // 提案层级 — 父提案：③ /to-tickets 拆出来的子提案挂在这里
    parentProposalId: proposal.parentProposalId,
    parent: parent ? parent.title : null,
    childProposalIds: library.proposals
      .filter((item) => !item.deletedAt && item.parentProposalId === proposal.id)
      .map((item) => item.id),
    progress,
    taskIds: library.tasks
      .filter((task) => !task.deletedAt && task.proposalId === proposal.id)
      .map((task) => task.id),
    createdAt: proposal.createdAt,
    updatedAt: proposal.updatedAt,
  }
}

export function findProposal(library: Library, ref: string) {
  const raw = ref.trim()
  const needle = raw.toLowerCase()
  if (!needle) return undefined
  return (
    library.proposals.find((proposal) => proposal.id === raw && !proposal.deletedAt) ??
    library.proposals.find(
      (proposal) => !proposal.deletedAt && proposal.title.toLowerCase() === needle,
    ) ??
    library.proposals.find(
      (proposal) => !proposal.deletedAt && proposal.title.toLowerCase().includes(needle),
    )
  )
}

export function text(value: unknown) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] }
}

/* ── Stage 20 — ChatRoom blackboard mirror ───────────────────────────────── */

export function presentRoom(library: Library, room: RoomBoard) {
  return {
    id: room.id,
    title: room.title,
    source: room.source,
    preset: room.preset,
    topicCount: library.roomTopics.filter((topic) => topic.roomId === room.id && !topic.deletedAt).length,
    postCount: library.roomPosts.filter((post) => post.roomId === room.id && !post.deletedAt).length,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  }
}

export function presentRoomTopic(library: Library, topic: RoomTopic) {
  return {
    id: topic.id,
    roomId: topic.roomId,
    title: topic.title,
    kind: topic.kind,
    status: topic.status,
    tags: topic.tags,
    createdBy: topic.createdBy,
    postCount: library.roomPosts.filter((post) => post.topicId === topic.id && !post.deletedAt).length,
    createdAt: topic.createdAt,
    updatedAt: topic.updatedAt,
  }
}

export function presentRoomAgentCard(card: RoomAgentCard) {
  return {
    id: card.id,
    roomId: card.roomId,
    name: card.name,
    url: card.url,
    description: card.description,
    agentId: card.agentId,
    skillId: card.skillId,
    timeoutMs: card.timeoutMs,
    provider: card.provider,
    billing: card.billing,
    enabled: card.enabled,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  }
}

export function presentRoomPost(post: RoomPost) {
  return {
    id: post.id,
    topicId: post.topicId,
    authorId: post.authorId,
    authorName: post.authorName,
    role: post.role,
    kind: post.kind,
    body: post.body,
    model: post.model,
    provider: post.provider,
    billing: post.billing,
    durationMs: post.durationMs,
    via: post.via,
    error: post.error,
    createdAt: post.createdAt,
  }
}

export function findProject(library: Library, ref: string) {
  const raw = ref.trim()
  const link = parseTodoUri(raw)
  const needle = (link?.project ?? raw).toLowerCase()
  if (!needle) return undefined
  return (
    library.projects.find((project) => project.id === needle && !project.deletedAt) ??
    library.projects.find((project) => !project.deletedAt && project.key === needle) ??
    library.projects.find(
      (project) => !project.deletedAt && project.title.toLowerCase() === needle,
    ) ??
    library.projects.find(
      (project) => !project.deletedAt && project.title.toLowerCase().startsWith(needle),
    )
  )
}

export function findLink(library: Library, ref: string) {
  const raw = ref.trim()
  const needle = raw.toLowerCase()
  const bare = (url: string) => url.toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '')
  const live = library.links.filter((link) => !link.deletedAt)
  const withoutScheme = bare(needle)
  return (
    live.find((link) => link.id === raw) ??
    live.find((link) => link.url.toLowerCase() === needle) ??
    live.find((link) => bare(link.url) === withoutScheme) ??
    live.find((link) => link.title.toLowerCase() === needle) ??
    live.find((link) => link.title.toLowerCase().includes(needle))
  )
}

export function findLinkCategory(library: Library, ref: string) {
  const needle = ref.trim().toLowerCase()
  if (!needle) return undefined
  return (
    library.linkCategories.find((category) => category.id === ref && !category.deletedAt) ??
    library.linkCategories.find(
      (category) => !category.deletedAt && category.title.toLowerCase() === needle,
    )
  )
}

/** `example.com/x` → `https://example.com/x`; anything not http(s) → ''. */
export function normalizeLinkUrl(input: string): string {
  const text = input.trim()
  if (!text) return ''
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`
  try {
    const url = new URL(withScheme)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : ''
  } catch {
    return ''
  }
}

export function presentLink(library: Library, link: WebLink) {
  const category = link.categoryId
    ? library.linkCategories.find((item) => item.id === link.categoryId && !item.deletedAt)
    : undefined
  let host = link.url
  try {
    host = new URL(link.url).host.replace(/^www\./, '')
  } catch {
    // keep the raw url
  }
  return {
    id: link.id,
    title: link.title,
    url: link.url,
    domain: host,
    host,
    favicon: `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`,
    notes: link.notes,
    accessMode: link.accessMode,
    pinned: link.pinned,
    category: category ? { id: category.id, title: category.title } : null,
    createdAt: link.createdAt,
    updatedAt: link.updatedAt,
  }
}

/** A git URL rather than a folder — the discriminator for a repo target. */
export function looksRemote(target: string): boolean {
  return /^(https?|git|ssh):\/\//i.test(target) || /^[^\s/]+@[^\s:]+:/.test(target)
}

/**
 * `repo` tool argument → `RepoRef | null`; `undefined` means “argument absent”.
 * Accepts `{ kind, target }`, a bare string, or `{ path | url }`.
 */
export function parseRepoArg(value: unknown): RepoRef | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value === 'string') {
    const target = value.trim()
    return target ? { kind: looksRemote(target) ? 'remote' : 'local', target } : null
  }
  if (typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  const target = String(record.target ?? record.path ?? record.url ?? '').trim()
  if (!target) return null
  const declared = record.kind === 'remote' || record.kind === 'local' ? record.kind : null
  return { kind: declared ?? (record.url || looksRemote(target) ? 'remote' : 'local'), target }
}

export function presentProject(library: Library, project: Project) {
  return {
    id: project.id,
    key: projectRef(project),
    title: project.title,
    notes: project.notes,
    repo: project.repo ?? null,
    area: project.areaId
      ? (library.areas.find((area) => area.id === project.areaId && !area.deletedAt)?.title ?? null)
      : null,
    color: project.color,
    uri: projectUri(project),
    openTasks: library.tasks.filter((task) => task.projectId === project.id && isOpen(task))
      .length,
  }
}

export function findArea(library: Library, ref: string) {
  const needle = ref.trim().toLowerCase()
  return (
    library.areas.find((area) => area.id === ref && !area.deletedAt) ??
    library.areas.find((area) => !area.deletedAt && area.title.toLowerCase() === needle) ??
    library.areas.find((area) => !area.deletedAt && area.title.toLowerCase().startsWith(needle))
  )
}

export function findTask(library: Library, id: string) {
  return library.tasks.find((task) => task.id === id)
}

export function findTaskRef(library: Library, ref: string): Task | undefined {
  const link = parseTodoUri(ref)
  const id = link?.taskId ?? ref.trim()
  return library.tasks.find((task) => task.id === id && !task.deletedAt)
}

export function findMemo(library: Library, ref: string): Memo | undefined {
  const id = parseTodoUri(ref)?.memoId ?? ref.trim()
  return library.memos.find((memo) => memo.id === id && !memo.deletedAt)
}

export function presentMemo(library: Library, memo: Memo) {
  const task = memo.taskId
    ? library.tasks.find((item) => item.id === memo.taskId && !item.deletedAt)
    : undefined
  const project = task?.projectId
    ? library.projects.find((item) => item.id === task.projectId && !item.deletedAt)
    : undefined
  return {
    id: memo.id,
    title: memo.title,
    body: memo.body,
    pinned: memo.pinned,
    taskId: memo.taskId,
    taskTitle: task ? task.title : null,
    projectKey: project ? projectRef(project) : null,
    uri: memoUri(memo.id),
    createdAt: memo.createdAt,
    updatedAt: memo.updatedAt,
  }
}

export function presentChatMessage(library: Library, message: ChatMessage) {
  const task = message.taskId
    ? library.tasks.find((item) => item.id === message.taskId && !item.deletedAt)
    : undefined
  const projectId = message.projectId ?? task?.projectId ?? null
  const project = projectId
    ? library.projects.find((item) => item.id === projectId && !item.deletedAt)
    : undefined
  return {
    id: message.id,
    taskId: message.taskId,
    taskTitle: task ? task.title : null,
    projectId,
    projectKey: project ? projectRef(project) : null,
    sender: message.sender,
    content: message.content,
    agentId: message.agentId,
    agentName: message.agentName,
    action: message.action,
    meta: message.meta,
    createdAt: message.createdAt,
    updatedAt: message.updatedAt,
  }
}

export function presentSkill(library: Library, skill: SkillEntry) {
  const links = library.skillLinks.filter((link) => !link.deletedAt && link.skillId === skill.id)
  const projects = links
    .map((link) => library.projects.find((project) => project.id === link.projectId && !project.deletedAt))
    .filter((project): project is Project => Boolean(project))
    .map((project) => ({ title: project.title, key: projectRef(project) }))
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    category: skill.categoryId,
    categoryLabel: skill.categoryLabel,
    classification: skill.source,
    headings: skill.headings,
    path: skill.path,
    relDir: skill.relDir,
    root: skill.rootId,
    bytes: skill.bytes,
    mtime: skill.mtime,
    hash: skill.hash,
    copies: skill.copyCount,
    projects,
    uri: skillUri(skill.id),
  }
}

export function findSkill(catalog: SkillCatalog | null, ref: string): SkillEntry | undefined {
  const needle = ref.trim().toLowerCase()
  if (!catalog || !needle) return undefined
  return (
    catalog.skills.find((skill) => skill.id === needle) ??
    catalog.skills.find((skill) => skill.name.toLowerCase() === needle) ??
    catalog.skills.find((skill) => skill.relDir.toLowerCase() === needle)
  )
}

/** Ensure tags exist; returns the ids for the given titles. */
export function ensureTags(library: Library, titles: string[], stamp: string) {
  const ids: string[] = []
  for (const raw of titles) {
    const title = raw.trim().replace(/^#/, '')
    if (!title) continue
    // Stage 30: match the way the UI does — emoji and case aside — so asking for
    // “Research” reuses the 💻 Research preset instead of inventing a twin.
    const key = tagKey(title)
    const existing =
      library.tags.find((tag) => !tag.deletedAt && tag.title.toLowerCase() === title.toLowerCase()) ??
      library.tags.find((tag) => !tag.deletedAt && tagKey(tag.title) === key)
    if (existing) {
      ids.push(existing.id)
      continue
    }
    const tag = {
      id: createId('tag'),
      title,
      color: '#30b0c7',
      preset: null,
      order: Date.now(),
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
    }
    library.tags = [...library.tags, tag]
    ids.push(tag.id)
  }
  return ids
}

export function applyStage(task: Task, stage: Task['stage'], stamp: string) {
  task.stage = stage
  if (stage === 'done') {
    task.status = 'completed'
    task.completedAt = task.completedAt ?? stamp
    // Stage 53 — 显式完成即结束验收：不留下过期的待验收标记与退回原因。
    task.reviewAt = null
    task.reviewNote = ''
  } else {
    task.status = 'open'
    task.completedAt = null
    if (stage === 'inbox') {
      task.projectId = null
      task.when = null
    }
  }
  task.updatedAt = stamp
}
